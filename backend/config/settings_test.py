import os
import tempfile
from uuid import uuid4
os.environ.setdefault('DJANGO_SECRET_KEY','only-for-isolated-tests-not-for-deployment')
from .settings import *
DATABASES={'default':{'ENGINE':'django.db.backends.sqlite3','NAME':BASE_DIR/'test.sqlite3'}}
if os.environ.get('ANNOTAFLOW_PLAYWRIGHT_MODULE'):
    # Django shares one in-memory connection between live-server threads.
    # A temporary file gives parallel browser requests separate connections.
    DATABASES['default']['TEST']={'NAME': os.path.join(tempfile.gettempdir(), f'annotaflow-{uuid4().hex}.sqlite3')}
PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher']
CELERY_TASK_ALWAYS_EAGER=True
