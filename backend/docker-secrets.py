"""Runtime decryption of encrypted environment variables (deployment helper, not app code).

For every environment variable named <NAME>_ENC with a non-empty value, decrypt it with the
Fernet key read from $SECRETS_KEY_FILE (default /run/secrets/nayak.key) and expose the
plaintext as <NAME> to the process that is executed next. Values are never printed.

Note: this protects secrets at rest (compose file, backups, git). It does NOT protect them
from anyone who controls the host or the running container: the key file and the decrypted
values are available there by design.

Usage: python docker-secrets.py <command> [args...]
"""
import os
import shutil
import sys


def fail(message: str) -> None:
    print(f"[secrets] ERROR: {message}", file=sys.stderr)
    sys.exit(78)


def main() -> None:
    if len(sys.argv) < 2:
        fail("no command to execute")

    encrypted = {k: v for k, v in os.environ.items() if k.endswith("_ENC") and v.strip()}
    if encrypted:
        key_file = os.environ.get("SECRETS_KEY_FILE", "/run/secrets/nayak.key")
        try:
            with open(key_file, "rb") as fh:
                key = fh.read().strip()
        except OSError as exc:
            fail(f"encrypted variables present but key file {key_file} is unreadable ({exc.strerror})")

        from cryptography.fernet import Fernet, InvalidToken

        try:
            fernet = Fernet(key)
        except (ValueError, TypeError):
            fail(f"key file {key_file} does not contain a valid Fernet key")

        for enc_name, token in encrypted.items():
            name = enc_name[: -len("_ENC")]
            if os.environ.get(name, "").strip():
                fail(f"both {name} and {enc_name} are set; keep only one")
            try:
                os.environ[name] = fernet.decrypt(token.strip().encode()).decode()
            except InvalidToken:
                fail(f"{enc_name} could not be decrypted with the provided key")
            del os.environ[enc_name]
        print(f"[secrets] decrypted {len(encrypted)} variable(s): "
              + ", ".join(sorted(k[:-4] for k in encrypted)), file=sys.stderr)

    command = shutil.which(sys.argv[1]) or sys.argv[1]
    os.execv(command, sys.argv[1:])


if __name__ == "__main__":
    main()
