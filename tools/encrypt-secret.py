"""Create the Fernet key and encrypted values for docker-compose.yml (*_ENC variables).

  python tools/encrypt-secret.py --genkey secrets/nayak.key    # create a new key file (once)
  python tools/encrypt-secret.py secrets/nayak.key             # prompts for a value (hidden), prints the token

Paste the printed token into e.g. GROQ_API_KEY_ENC in docker-compose.yml and leave GROQ_API_KEY empty.
Never commit the key file. Requires: pip install cryptography
"""
import getpass
import os
import sys

from cryptography.fernet import Fernet


def main() -> None:
    args = sys.argv[1:]
    if len(args) == 2 and args[0] == "--genkey":
        path = args[1]
        if os.path.exists(path):
            sys.exit(f"{path} already exists; refusing to overwrite")
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as fh:
            fh.write(Fernet.generate_key())
        print(f"key written to {path} (keep it private; never commit it)")
        return
    if len(args) != 1:
        sys.exit(__doc__)
    with open(args[0], "rb") as fh:
        fernet = Fernet(fh.read().strip())
    value = getpass.getpass("value to encrypt (hidden): ")
    if not value:
        sys.exit("empty value")
    print(fernet.encrypt(value.encode()).decode())


if __name__ == "__main__":
    main()
