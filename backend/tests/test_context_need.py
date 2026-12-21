"""Rules-only context signals: deterministic, no model, no network."""
import json
from django.contrib.auth.models import User
from django.test import TestCase, SimpleTestCase
from core.models import Project, Membership, Source, Comment
from core.services.context_need import (MIN_MEANINGFUL_TOKENS, REASON_CODES, assess,
    assess_comment, is_emoji_only, summarize, word_tokens)


class Row:
    """Minimal stand-in for a Comment row; keeps unit tests free of the ORM."""

    def __init__(self, text='', parent_external_id='', context=''):
        self.text = text
        self.parent_external_id = parent_external_id
        self.context = context


class AssessRulesTests(SimpleTestCase):
    def test_self_contained_comment_needs_no_context(self):
        result = assess('Thằng này ngu vãi, đừng xem kênh nó nữa.')
        self.assertFalse(result['needs_context'])
        self.assertEqual(result['reasons'], [])
        self.assertEqual(result['score'], 0)

    def test_reply_without_parent_text_is_flagged(self):
        result = assess('ông này nói chuẩn đấy', parent_external_id='abc123')
        self.assertTrue(result['needs_context'])
        self.assertIn('reply_without_parent', result['reasons'])

    def test_reply_with_parent_text_is_not_flagged_for_missing_parent(self):
        result = assess('Đồng ý với bạn, phân tích rất rõ ràng và dễ hiểu.',
                        parent_external_id='abc123',
                        parent_comment_text='Video này giải thích chưa đủ.')
        self.assertNotIn('reply_without_parent', result['reasons'])

    def test_root_comment_is_never_flagged_for_missing_parent(self):
        result = assess('Không có gì đặc biệt ở đây cả.', parent_external_id='')
        self.assertNotIn('reply_without_parent', result['reasons'])

    def test_whitespace_parent_text_counts_as_missing(self):
        result = assess('Thật à', parent_external_id='abc123', parent_comment_text='   \n  ')
        self.assertIn('reply_without_parent', result['reasons'])

    def test_two_tokens_is_too_short(self):
        result = assess('hay quá')
        self.assertIn('too_short', result['reasons'])

    def test_emoji_only_is_flagged_but_not_also_too_short(self):
        result = assess('😂😂😂')
        self.assertEqual(result['reasons'], ['emoji_only'])

    def test_emoji_only_takes_precedence_over_too_short(self):
        result = assess('👍')
        self.assertEqual(result['reasons'], ['emoji_only'])

    def test_repeated_emoji_variation_selectors_are_still_emoji_only(self):
        self.assertTrue(is_emoji_only('❤️\u200d🔥'))

    def test_digits_and_punctuation_alone_are_emoji_only(self):
        self.assertTrue(is_emoji_only('2020 ... !!!'))

    def test_text_with_letters_is_not_emoji_only(self):
        self.assertFalse(is_emoji_only('ok'))

    def test_reasons_are_ordered_by_weight(self):
        result = assess('😂', parent_external_id='abc123')
        self.assertEqual(result['reasons'], ['reply_without_parent', 'emoji_only'])
        self.assertGreater(result['score'], 100)

    def test_three_tokens_is_not_too_short(self):
        result = assess('quá hay luôn')
        self.assertNotIn('too_short', result['reasons'])

    def test_word_tokens_strips_punctuation_and_emoji(self):
        self.assertEqual(word_tokens('ngu vãi 😂 !!!'), ['ngu', 'vãi'])

    def test_thresholds_are_exposed_for_the_report(self):
        self.assertEqual(MIN_MEANINGFUL_TOKENS, 3)
        self.assertEqual(set(REASON_CODES),
                         {'reply_without_parent', 'too_short', 'emoji_only'})


class SummarizeTests(SimpleTestCase):
    def test_summarize_counts_rows_and_reasons(self):
        rows = [Row('Câu này đủ dài để tự đứng một mình.'),
                Row('hay quá'),
                Row('😂'),
                Row('ông này nói chuẩn', parent_external_id='x1')]
        report = summarize(rows)
        self.assertEqual(report['total'], 4)
        self.assertEqual(report['need_context'], 3)
        self.assertEqual(report['by_reason']['too_short'], 1)
        self.assertEqual(report['by_reason']['emoji_only'], 1)
        self.assertEqual(report['by_reason']['reply_without_parent'], 1)

    def test_two_reasons_on_one_row_count_twice(self):
        report = summarize([Row('😂', parent_external_id='x1')])
        self.assertEqual(report['need_context'], 1)
        self.assertEqual(sum(report['by_reason'].values()), 2)

    def test_empty_input_is_zeroed(self):
        report = summarize([])
        self.assertEqual(report['total'], 0)
        self.assertEqual(report['need_context'], 0)
        self.assertTrue(all(v == 0 for v in report['by_reason'].values()))


class AssessCommentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('manager', password='x')
        self.project = Project.objects.create(name='P', owner=self.user)
        Membership.objects.create(project=self.project, user=self.user, role='manager')
        self.source = Source.objects.create(project=self.project, name='S', kind='youtube')

    def _comment(self, text, **extra):
        return Comment.objects.create(project=self.project, source=self.source, text=text, **extra)

    def test_assess_comment_reads_stored_fields(self):
        reply = self._comment('ông này nói chuẩn đấy', parent_external_id='abc')
        self.assertTrue(assess_comment(reply)['needs_context'])

    def test_flag_clears_once_the_parent_text_arrives(self):
        reply = self._comment('ông này nói chuẩn đấy', parent_external_id='abc')
        self.assertTrue(assess_comment(reply)['needs_context'])
        reply.context = 'Video này giải thích chưa đủ, tôi không đồng ý.'
        reply.save(update_fields=['context'])
        reply.refresh_from_db()
        self.assertFalse(assess_comment(reply)['needs_context'])


class ContextNeedEndpointTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('manager', password='x')
        self.project = Project.objects.create(name='P', owner=self.user)
        Membership.objects.create(project=self.project, user=self.user, role='manager')
        self.source = Source.objects.create(project=self.project, name='S', kind='youtube')
        Comment.objects.create(project=self.project, source=self.source,
                               text='Câu này đủ dài để tự đứng một mình.')
        Comment.objects.create(project=self.project, source=self.source, text='hay quá')
        Comment.objects.create(project=self.project, source=self.source, text='😂')
        Comment.objects.create(project=self.project, source=self.source,
                               text='ông này nói chuẩn', parent_external_id='abc')
        self.client.force_login(self.user)

    def test_manager_sees_the_context_need_summary(self):
        response = self.client.get('/api/studio/context-need', {'project': self.project.pk})
        self.assertEqual(response.status_code, 200)
        payload = json.loads(response.content)
        self.assertEqual(payload['total'], 4)
        self.assertEqual(payload['need_context'], 3)
        self.assertEqual(payload['by_reason']['reply_without_parent'], 1)
        self.assertEqual(payload['by_reason']['too_short'], 1)
        self.assertEqual(payload['by_reason']['emoji_only'], 1)

    def test_summary_rejects_a_project_the_user_cannot_manage(self):
        outsider = User.objects.create_user('outsider', password='x')
        self.client.force_login(outsider)
        response = self.client.get('/api/studio/context-need', {'project': self.project.pk})
        self.assertEqual(response.status_code, 404)

    def test_workspace_row_exposes_the_signal(self):
        comment = Comment.objects.filter(text='😂').first()
        response = self.client.get('/api/studio/workspace',
                                   {'project': self.project.pk, 'comment': comment.pk})
        self.assertEqual(response.status_code, 200)
        row = json.loads(response.content)['comment']
        self.assertTrue(row['needs_context'])
        self.assertIn('emoji_only', row['context_reasons'])
