import os
import secrets
import sys

# Add backend directory to sys.path so 'app' can be imported from root or backend/
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))

# app.main builds the default app on import, which needs a SECRET_KEY outside mock mode.
# Tests get a throwaway random key unless the environment already provides one.
os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))
