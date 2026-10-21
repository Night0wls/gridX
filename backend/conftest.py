import sys
import os

# Add backend directory to sys.path so 'app' can be imported from root or backend/
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
