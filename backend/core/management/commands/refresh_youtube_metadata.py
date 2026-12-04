"""Backfill source metadata only; comments and annotations are never modified."""
import httpx
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from core.models import Source
from core.services.youtube_context import video_metadata
from integrations.secrets import decrypt
from studio.models import UserProfile
from studio.services.projects import mutation_guard


class Command(BaseCommand):
    help = 'Bổ sung mô tả YouTube cho nguồn cũ bằng API key của chủ dự án hoặc cấu hình máy chủ.'

    def add_arguments(self, parser):
        parser.add_argument('--project', type=int)
        parser.add_argument('--source', type=int)

    def handle(self, *args, **options):
        sources = Source.objects.filter(kind='youtube').exclude(external_id='').select_related('project__owner')
        if options['project'] is not None:
            sources = sources.filter(project_id=options['project'])
        if options['source'] is not None:
            sources = sources.filter(pk=options['source'])
        count = 0
        with httpx.Client(timeout=45, follow_redirects=False) as client:
            for source in sources:
                if 'description' in (source.metadata or {}):
                    continue
                profile = UserProfile.objects.filter(user=source.project.owner).first()
                key = decrypt(profile.youtube_key) if profile and profile.youtube_key else settings.YOUTUBE_API_KEY
                if not key:
                    raise CommandError(f'Nguồn #{source.pk}: chưa cấu hình YouTube API key của chủ dự án hoặc máy chủ.')
                try:
                    mutation_guard(source.project, source.project.owner, True)
                    response = client.get('https://www.googleapis.com/youtube/v3/videos',
                        params={'key': key, 'part': 'snippet,statistics', 'id': source.external_id})
                    if response.status_code != 200:
                        raise CommandError(f'YouTube HTTP {response.status_code}; kiểm tra khóa, quota và video.')
                    items = response.json().get('items', [])
                    if not items:
                        self.stderr.write(f'Không tìm thấy video cho nguồn #{source.pk}.')
                        continue
                    with transaction.atomic():
                        mutation_guard(source.project, source.project.owner, True)
                        current = Source.objects.select_for_update().get(pk=source.pk)
                        if 'description' in (current.metadata or {}):
                            continue
                        current.metadata = video_metadata(items[0], current.metadata)
                        current.name = (current.metadata['title'] or current.name)[:200]
                        current.save(update_fields=['name', 'metadata'])
                    count += 1
                except (httpx.HTTPError, PermissionError, ValueError):
                    # Transport exceptions can contain the API key in the URL.
                    raise CommandError(f'Không thể cập nhật nguồn #{source.pk}; kiểm tra kết nối, quyền và cấu hình.') from None
        self.stdout.write(self.style.SUCCESS(f'Đã cập nhật {count} nguồn YouTube.'))
