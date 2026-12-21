from django.test import SimpleTestCase
from studio.services.paired_scores import paired_scores


class PairedScoresTests(SimpleTestCase):
    def test_cluster_interval_draws_same_sources_for_both_models(self):
        rows = [(i // 4, i % 2, 1 - i % 2, i % 2) for i in range(20)]
        score = paired_scores(rows, ['A', 'B'], True)
        self.assertEqual(score['delta_macro_f1'], 1)
        ci = score['delta_macro_f1_95']
        self.assertEqual((ci['low'], ci['high'], ci['clusters']), (1, 1, 5))
        same = [(i // 4, i % 2, i % 3, i % 3) for i in range(24)]
        ci = paired_scores(same, ['A', 'B', 'C'], True)['delta_macro_f1_95']
        self.assertEqual((ci['low'], ci['high']), (0, 0))

    def test_sources_and_sample_size_must_both_be_sufficient(self):
        for n, groups in [(19, 5), (20, 4)]:
            rows = [(i % groups, 0, 0, 1) for i in range(n)]
            self.assertIsNone(paired_scores(rows, ['A', 'B'], True)['delta_macro_f1_95'])
        self.assertIsNone(paired_scores([], ['A', 'B'], True))
