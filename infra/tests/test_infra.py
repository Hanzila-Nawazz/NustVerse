import base64
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

ROOT = Path(__file__).resolve().parents[1]

def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

renderer = module('renderer', ROOT / 'kong/render.py')
preflight = module('preflight', ROOT / 'preflight.py')
initializer = module('initializer', ROOT / 'init-local.py')


def b64url(number, size=None):
    raw = number.to_bytes(size or (number.bit_length() + 7) // 8, 'big')
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode()


class InfrastructureTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name)
        (self.path / '.env.example').write_text((ROOT / '.env.example').read_text())
        initializer.generate(self.path)
        self.env = preflight.load(self.path / '.env.local')

    def tearDown(self):
        self.temp.cleanup()

    def test_private_generated_credentials_are_preserved(self):
        self.assertEqual(stat.S_IMODE((self.path / '.env.local').stat().st_mode), 0o600)
        with self.assertRaises(FileExistsError):
            initializer.generate(self.path)
        preflight.validate(self.env)
        secrets = [self.env[k] for k in ['NEXT_DB_PASSWORD', 'FILE_CHECK_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'CONTENT_CHECK_DB_PASSWORD']]
        self.assertEqual(len(set(secrets)), 4)

    def test_upgrade_adds_only_content_check_entries(self):
        target = self.path / '.env.local'
        keys = initializer.content_check_entries('', '').keys()
        original = {key: value for key, value in self.env.items() if key not in keys}
        target.write_text('\n'.join(f'{key}={value}' for key, value in original.items()))
        initializer.add_content_check(self.path)
        updated = preflight.load(target)
        self.assertEqual({key: updated[key] for key in original}, original)
        preflight.validate(updated)
        initializer.add_content_check(self.path)
        self.assertEqual(preflight.load(target), updated)

    def test_local_guard_rejects_remote_and_owner_connections(self):
        for key in ['NEXT_DATABASE_URL', 'FILE_CHECK_DATABASE_URL', 'CONTENT_CHECK_DATABASE_URL', 'AUTH_DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_JWKS_URL', 'NATS_URL', 'REDIS_URL', 'STORAGE_PUBLIC_ENDPOINT']:
            values = dict(self.env)
            values[key] = 'postgresql://postgres:secret@remote.example:5432/postgres'
            with self.subTest(key=key), self.assertRaises(ValueError):
                preflight.validate(values)
        with self.assertRaises(ValueError):
            preflight.validate(dict(self.env, SMTP_HOST='smtp.example'))
        with self.assertRaises(ValueError):
            preflight.validate(dict(self.env, CONTENT_CHECK_PROVIDER='azure'))

    def test_renderer_is_offline_and_escapes_secrets(self):
        env = dict(self.env, SUPABASE_JWT_SECRET='a' * 32 + '"\n\\', REDIS_PASSWORD='quotes"and\nnewlines')
        with patch('socket.socket', side_effect=AssertionError('network forbidden')):
            config = renderer.build(env)
            output = self.path / 'kong.json'
            renderer.write(config, output)
        self.assertEqual(json.loads(output.read_text()), config)
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
        self.assertEqual(config['consumers'][0]['jwt_secrets'][0]['secret'], env['SUPABASE_JWT_SECRET'])
        self.assertEqual(config['services'][0]['url'], 'http://next-api:3000')
        self.assertEqual(config['services'][0]['retries'], 0)

    def test_renderer_fails_closed(self):
        for changes in [dict(SUPABASE_JWT_ALGORITHMS='HS256'), dict(APP_ENV='production'), dict(SUPABASE_JWT_SECRET=''), dict(REDIS_PORT='0'), dict(REDIS_DB='-1'), dict(REDIS_TLS='bad'), dict(CORS_ALLOWED_ORIGINS='*'), dict(TRUSTED_PROXY_SECRET='"injection'), dict(SUPABASE_JWT_ISSUER='missing')]:
            with self.subTest(changes=changes), self.assertRaises((ValueError, TypeError)):
                renderer.build(dict(self.env, **changes))

    def production_env(self):
        env = dict(self.env, APP_ENV='production', SUPABASE_JWT_ISSUER='https://example.test/auth/v1',
                   SUPABASE_JWKS_URL='https://example.test/auth/v1/.well-known/jwks.json')
        del env['SUPABASE_JWT_SECRET']
        return env

    def test_public_jwks_loads_rotation_keys_and_bearers_only(self):
        ec_keys = [ec.generate_private_key(ec.SECP256R1()).public_key() for _ in range(2)]
        rsa_key = rsa.generate_private_key(public_exponent=65537, key_size=2048).public_key()
        jwks = []
        for kid, key in zip(['current', 'standby'], ec_keys):
            numbers = key.public_numbers()
            jwks.append(dict(kty='EC', crv='P-256', x=b64url(numbers.x, 32), y=b64url(numbers.y, 32),
                             kid=kid, alg='ES256', use='sig', key_ops=['verify']))
        numbers = rsa_key.public_numbers()
        jwks.extend([dict(kty='RSA', n=b64url(numbers.n), e=b64url(numbers.e), kid='rsa'),
                     dict(kty='oct', alg='HS256', kid='legacy')])

        env = self.production_env()
        with patch.object(renderer, 'fetch_jwks', return_value={'keys': jwks}) as fetch:
            config = renderer.build(env)
            fetch.assert_called_once()
            self.assertEqual(fetch.call_args.args[0].geturl(), env['SUPABASE_JWKS_URL'])
            self.assertEqual([item['key'] for item in config['consumers'][0]['jwt_secrets']], ['current', 'standby'])
            config = renderer.build(dict(env, SUPABASE_JWT_ALGORITHMS='ES256,RS256'))

        expected = []
        for kid, alg, key in zip(['current', 'standby', 'rsa'], ['ES256', 'ES256', 'RS256'], [*ec_keys, rsa_key]):
            pem = key.public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo).decode()
            expected.append(dict(key=kid, algorithm=alg, rsa_public_key=pem))
        self.assertEqual(config['consumers'][0]['jwt_secrets'], expected)
        for route in config['services'][0]['routes']:
            for plugin in route['plugins']:
                if plugin['name'] == 'jwt':
                    self.assertEqual(plugin['config']['key_claim_name'], 'kid')
                    self.assertEqual(plugin['config']['uri_param_names'], [])
                    self.assertEqual(plugin['config']['cookie_names'], [])
                    self.assertEqual(plugin['config']['claims_to_verify'], ['exp'])

    def test_production_requires_https_jwks_and_refuses_shared_secret(self):
        env = self.production_env()
        with patch.object(renderer, 'fetch_jwks', side_effect=AssertionError('unexpected fetch')):
            for changes, key in [
                (dict(SUPABASE_JWT_SECRET='synthetic' * 4), 'SUPABASE_JWT_SECRET'),
                (dict(SUPABASE_JWKS_URL='http://example.test/jwks'), 'SUPABASE_JWKS_URL'),
                (dict(SUPABASE_JWKS_URL='https://user@example.test/jwks'), 'SUPABASE_JWKS_URL'),
                (dict(SUPABASE_JWKS_URL=''), 'SUPABASE_JWKS_URL'),
            ]:
                with self.subTest(key=key), self.assertRaisesRegex(ValueError, key):
                    renderer.build(dict(env, **changes))

    def test_jwks_rejects_empty_malformed_or_ambiguous_signing_keys(self):
        env = self.production_env()
        key = ec.generate_private_key(ec.SECP256R1()).public_key().public_numbers()
        jwk = dict(kty='EC', crv='P-256', x=b64url(key.x, 32), y=b64url(key.y, 32), kid='current')
        for keys in [[], 'invalid', [None], [jwk, jwk], [dict(jwk, kid='')], [dict(jwk, x='bad')],
                     [dict(jwk, use='enc')], [dict(jwk, key_ops=['sign'])], [dict(kty='oct', alg='HS256')]]:
            with self.subTest(keys=keys), patch.object(renderer, 'fetch_jwks', return_value={'keys': keys}):
                with self.assertRaises(ValueError):
                    renderer.build(env)

    def test_route_policy_matrix(self):
        routes = renderer.build(self.env)['services'][0]['routes']
        def match(path, method):
            for route in sorted(routes, key=lambda r: r['regex_priority'], reverse=True):
                if method in route.get('methods', [method]) and any(re.match(p[1:], path) for p in route['paths']):
                    return route
        for path in ['/api/v1/readyz', '/api/v1/readyz/', '/api/v1/auth/hooks/before-user-created', '/api/v1/auth/hooks/before-user-created/']:
            for method in ['GET', 'POST', 'OPTIONS', 'DELETE']:
                self.assertEqual(match(path, method)['name'], 'blocked-internal')
        for name in ['register', 'login', 'refresh', 'verify', 'resend', 'password-reset', 'oauth/azure/start', 'oauth/callback']:
            self.assertEqual(match('/api/v1/auth/' + name, 'POST')['name'], 'auth-public')
            self.assertEqual(match('/api/v1/auth/' + name + '/extra', 'POST')['name'], 'protected-api')
        for path in ['/api/docs', '/api/docs/']:
            self.assertEqual(match(path, 'GET')['name'], 'operations-public')
            self.assertEqual(match(path, 'POST')['name'], 'public-method-fallback')
            self.assertNotIn('jwt', {p['name'] for p in match(path, 'GET')['plugins']})
        self.assertIsNone(match('/api/docs/extra', 'GET'))
        self.assertEqual(match('/api/v1/auth/logout', 'POST')['name'], 'protected-api')
        self.assertEqual(match('/api/v1/search', 'GET')['name'], 'search-protected')
        self.assertEqual(match('/api/v1/resources/drafts', 'POST')['name'], 'protected-api')
        self.assertIsNone(match('/prefix/api/v1/auth/login', 'POST'))

    def test_every_endpoint_policy(self):
        routes = renderer.build(self.env)['services'][0]['routes']
        count = 0
        for line in (ROOT.parent / 'blueprint/ENDPOINTS.md').read_text().splitlines():
            parts = [p.strip() for p in line.split('|')]
            if len(parts) < 6 or parts[2] not in ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']:
                continue
            count += 1
            method, path, guard = parts[2:5]
            path = re.sub(r'\{[^}]+\}', 'eeeeeeee-1111-4111-8111-111111111111', path)
            matched = next(r for r in sorted(routes, key=lambda r: r['regex_priority'], reverse=True)
                           if method in r.get('methods', [method]) and any(re.match(p[1:], path) for p in r['paths']))
            plugins = {p['name'] for p in matched['plugins']}
            if guard not in ['Public', 'Internal', 'Hook']:
                self.assertIn('jwt', plugins, path)
            elif guard in ['Internal', 'Hook']:
                self.assertIn('request-termination', plugins, path)
            else:
                self.assertNotIn('jwt', plugins, path)
        self.assertEqual(count, 124)
    def test_signed_storage_gateway_is_method_and_host_scoped(self):
        ca = self.path / 'ca.crt'
        ca.write_text('-----BEGIN CERTIFICATE-----\nU1lOVEhFVElD\n-----END CERTIFICATE-----\n')
        env = dict(self.env, KONG_API_HOST='api.example.test', KONG_STORAGE_HOST='files.example.test',
                   KONG_STORAGE_UPSTREAM='https://minio:9000', KONG_STORAGE_CA_FILE=str(ca))
        config = renderer.build(env)
        api, storage = config['services']
        self.assertTrue(all(route['hosts'] == ['api.example.test'] for route in api['routes']))
        self.assertTrue(all(plugin['service'] == 'next-api' for plugin in config['plugins']))
        self.assertTrue(storage['tls_verify'])
        self.assertEqual(storage['ca_certificates'], [config['ca_certificates'][0]['id']])
        put, get = storage['routes']
        self.assertTrue(all(route['paths'][0].startswith('~/') for route in storage['routes']))
        key = 'eeeeeeee-1111-4111-8111-111111111111'
        self.assertRegex(f'/quarantine/{key}/{key}', put['paths'][0][1:])
        self.assertNotRegex(f'/quarantine/{key}/{key}/{key}', put['paths'][0][1:])
        self.assertRegex(f'/resources/{key}/{key}/{key}', get['paths'][0][1:])
        self.assertRegex(f'/avatars/{key}/{key}', get['paths'][1][1:])
        self.assertNotRegex(f'/avatars/{key}/{key}/{key}', get['paths'][1][1:])
        self.assertNotRegex(f'/avatars/{key}', get['paths'][1][1:])
        self.assertTrue(all(path.startswith('~/') for route in storage['routes'] for path in route['paths']))
        self.assertNotRegex('/minio/health/live', get['paths'][0][1:])
        self.assertEqual(put['methods'], ['PUT', 'OPTIONS'])
        self.assertEqual(get['methods'], ['GET', 'OPTIONS'])
        self.assertTrue(all(route['hosts'] == ['files.example.test'] and route['preserve_host']
                            and not route['strip_path'] for route in storage['routes']))
        with self.assertRaises(ValueError):
            renderer.build(dict(env, KONG_API_HOST=env['KONG_STORAGE_HOST']))

    def test_compose_security_and_image_contracts(self):
        config = json.loads((ROOT / 'docker-compose.yml').read_text())
        services = config['services']
        self.assertTrue(config['networks']['private']['internal'])
        for name, service in services.items():
            self.assertNotIn('env_file', service)
            self.assertNotIn('privileged', service)
            for binding in service.get('ports', []):
                self.assertTrue(binding.startswith('127.0.0.1:'))
            if service.get('restart') != 'no':
                self.assertIn('healthcheck', service, name)
            self.assertNotIn(':latest', service.get('image', ''))
        for name in ['next-api', 'file-check-worker', 'notification-worker']:
            self.assertTrue(services[name]['read_only'])
            self.assertNotIn('ports', services[name])
        self.assertNotIn('SUPABASE_JWT_SECRET', services['file-check-worker']['environment'])
        self.assertNotIn('MINIO_ROOT_PASSWORD', services['next-api']['environment'])
        self.assertEqual(services['kong']['environment']['KONG_ADMIN_LISTEN'], 'off')
        self.assertEqual(services['kong-config']['network_mode'], 'none')


if __name__ == '__main__':
    unittest.main()
