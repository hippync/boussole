# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately. Open the **Security** tab of this repository and click **Report a vulnerability**. Do not open a public issue or pull request for a security problem.

Include what you found, how to reproduce it, and what an attacker could do with it.

Reports that matter most for Boussole:

- any way for a student, or for the model, to read an answer key, a written hint or feedback from the `solutions` schema or `course-packs/*/solutions/`;
- any way to act in a course, or with a role, that the session does not grant;
- any way for student text to change the tutor's instructions.

## Supported versions

Boussole is pre-alpha and has no release yet. Only the `main` branch is in scope.

## Related

How Boussole is designed to stop students from extracting solutions is described in [docs/SECURITY.md](../docs/SECURITY.md). That document covers the product's anti-cheat design, not vulnerability reporting.
