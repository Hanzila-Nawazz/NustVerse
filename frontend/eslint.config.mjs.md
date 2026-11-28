# `frontend/eslint.config.mjs`

Export flat ESLint config using eslint-config-next/core-web-vitals and typescript via FlatCompat
(@eslint/eslintrc) if the pinned Next15 package does not expose native flat exports. Ignore .next/**,
node_modules/**, coverage/**, next-env.d.ts. For server modules forbid client directives, browser Supabase,
console.log secrets, unsafe eval and explicit any; permit Next generated framework typing only.
Script eslint . --max-warnings=0, no removed next lint command. Test lint on a deliberately unsafe sample.
