"""Independent evaluation snapshots. A deleted source must not change a locked test set."""
from django.conf import settings
from django.db import models

from core.models import Project
from .collaboration import LabelSchema


class ReferenceSet(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='reference_sets')
    schema = models.ForeignKey(LabelSchema, on_delete=models.RESTRICT)
    name = models.CharField(max_length=160)
    origin = models.JSONField(default=dict)
    previous = models.OneToOneField('self', null=True, on_delete=models.RESTRICT, related_name='successor')
    version = models.PositiveIntegerField(default=1)
    creator = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    reader_a = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    reader_b = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    judge = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    status = models.CharField(max_length=16, default='draft')
    created_at = models.DateTimeField(auto_now_add=True)
    locked_at = models.DateTimeField(null=True)
    locked_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')

    @property
    def judge_prior_exposure(self):
        # Sets created under the original rules always required an unexposed judge.
        return self.origin.get('judge_prior_exposure') is True


class ReferenceItem(models.Model):
    dataset = models.ForeignKey(ReferenceSet, related_name='items', on_delete=models.CASCADE)
    original_id = models.PositiveBigIntegerField()
    source_id_snapshot = models.PositiveBigIntegerField(null=True)
    text = models.TextField()
    context = models.TextField(blank=True)
    text_hash = models.CharField(max_length=64)
    archived = models.JSONField(default=dict)
    vote_a = models.JSONField(default=dict)
    vote_b = models.JSONField(default=dict)
    decision = models.JSONField(default=dict)
    spot_check = models.BooleanField(default=False)
    final_label = models.CharField(max_length=64, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['dataset', 'original_id'], name='unique_reference_item')]
