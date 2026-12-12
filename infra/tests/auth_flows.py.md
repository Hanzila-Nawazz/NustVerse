# Local Auth email acceptance

`python3 infra/tests/auth_flows.py` uses loopback Kong and Mailpit on the local Compose stack.
Synthetic records cover signup resend, private reset acceptance, rejection of invalid and reused links,
password reset with access and refresh revocation, new-address domain and school limits, dual email
confirmation, and the reauthentication code for an older session. The fixtures retain unique local
accounts and catalogue rows. Only the session creation timestamp is aged, using local SQL. No token
or email body is printed. The SRS suite reuses this flow and restores its temporary rate setting.

`student_account` runs when the script is started directly. It signs up with a student address on a synthetic school
domain, verifies from the student inbox, signs in with both addresses, and checks that a repeat sign-up creates no
second user and only mails a reset link. It also checks that an older account on the school address still signs in.
