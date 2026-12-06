"""Single-process Django preparation (migrate, seed_demo, job recovery) + native WSGI server."""
import hashlib
from pathlib import Path
import sys

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.handlers import StaticFilesHandler
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.core.servers import basehttp
from django.db import DatabaseError, close_old_connections, connection

from core.models import Job, Project, Source


def _db_key():
    db = settings.DATABASES['default']
    return f"{db.get('ENGINE','')}|{db.get('HOST','')}|{db.get('PORT','')}|{db.get('NAME','')}"


def _migrations_digest():
    digest = hashlib.sha256()
    base = Path(settings.BASE_DIR)
    for path in sorted(base.glob('*/migrations/*.py')):
        digest.update(str(path.relative_to(base)).encode('utf-8'))
        digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


def _seed_digest():
    digest = hashlib.sha256()
    candidates = [
        Path(settings.ROOT_DIR) / 'dist' / 'assets' / 'demo-data.json',
        Path(settings.BASE_DIR) / 'core' / 'management' / 'commands' / 'seed_demo.py',
    ]
    bundle_dir = Path(settings.BASE_DIR) / 'artifacts' / 'transformers' / 'vihos-full'
    if bundle_dir.is_dir():
        candidates.extend(sorted(bundle_dir.rglob('verified.json')))
        candidates.extend(sorted(bundle_dir.rglob('metrics.json')))
    for path in candidates:
        if path.is_file():
            digest.update(path.name.encode('utf-8'))
            digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


def _applied_migrations_marker():
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT COUNT(*), COALESCE(MAX(id), 0) FROM django_migrations')
            count, max_id = cursor.fetchone()
        return f'{count}:{max_id}'
    except DatabaseError:
        connection.close()
        return None


def prepare_native(force=False, stdout=None, stamp_dir=None):
    stamp_root = Path(stamp_dir) if stamp_dir else Path(sys.prefix)
    stamp_root.mkdir(parents=True, exist_ok=True)
    db_key = _db_key()

    mig_stamp = stamp_root / '.annotaflow-migrate'
    mig_digest = _migrations_digest()
    applied = _applied_migrations_marker()
    expected_mig = f'{db_key}|{mig_digest}|{applied}'
    migrated = False
    if force or applied is None or not mig_stamp.is_file() or mig_stamp.read_text(encoding='utf-8').strip() != expected_mig:
        call_command('migrate', interactive=False, verbosity=1, stdout=stdout)
        applied = _applied_migrations_marker()
        mig_stamp.write_text(f'{db_key}|{mig_digest}|{applied}', encoding='utf-8')
        migrated = True

    seed_stamp = stamp_root / '.annotaflow-seed'
    expected_seed = f'{db_key}|{_seed_digest()}'
    demo_present = (
        User.objects.filter(username='tv1').exists()
        and Project.objects.filter(name='Bình luận YouTube tiếng Việt').exists()
    )
    seeded = False
    if force or not demo_present or not seed_stamp.is_file() or seed_stamp.read_text(encoding='utf-8').strip() != expected_seed:
        call_command('seed_demo', stdout=stdout)
        seed_stamp.write_text(expected_seed, encoding='utf-8')
        seeded = True

    recovered = 0
    if settings.JOB_RUNNER == 'threads':
        recovered = Job.objects.filter(status__in=['queued', 'running']).update(
            status='failed',
            message='Server local da dung. Bam Tiep tuc de phuc hoi tu checkpoint.',
        )
        Source.objects.filter(fetch_state='running').update(fetch_state='failed')

    return {'migrated': migrated, 'seeded': seeded, 'recovered': recovered}


class Command(BaseCommand):
    help = 'Prepare local DB (cached migrate/seed + job recovery) and start native WSGI server.'
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument('--addrport', default='127.0.0.1:8000')
        parser.add_argument('--force-prepare', action='store_true')

    def handle(self, *args, **options):
        result = prepare_native(force=options['force_prepare'], stdout=self.stdout)
        if result['recovered']:
            self.stdout.write(f"Local recovery: {result['recovered']} interrupted jobs now resumable.")
        close_old_connections()
        host, port_s = options['addrport'].rsplit(':', 1)
        handler = basehttp.get_internal_wsgi_application()
        if settings.DEBUG:
            handler = StaticFilesHandler(handler)
        basehttp.run(host, int(port_s), handler, threading=True)
