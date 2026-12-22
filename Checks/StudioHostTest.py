import unittest
from unittest.mock import patch
import StudioHost as host


class RecoveryTest(unittest.TestCase):
    def test_fresh_child_preserves_progress(self):
        progress = []
        def attempt(engine, ios, mode, folder, report):
            report(0)
            if len(progress) == 1:
                report(.5)
                raise host.NativeAbort()
            report(.9)
            return {'playable': []}
        with patch.object(host, '_infer_once', side_effect=attempt):
            score = host.infer(None, None, 'analyze', None, progress.append)
        self.assertEqual(progress, [0, .5, .5, .9])
        self.assertEqual(score, {'playable': []})

    def test_only_one_retry_and_only_for_an_aborted_score(self):
        for mode, error, attempts in [
            ('vocals', host.NativeAbort, 2), ('separate', host.NativeAbort, 1),
            ('analyze', TimeoutError, 1), ('analyze', ValueError, 1),
            ('analyze', BrokenPipeError, 1)
        ]:
            with patch.object(host, '_infer_once', side_effect=error) as run:
                with self.assertRaises(error):
                    host.infer(None, None, mode, None, lambda _: None)
                self.assertEqual(run.call_count, attempts)


if __name__ == '__main__':
    unittest.main()
