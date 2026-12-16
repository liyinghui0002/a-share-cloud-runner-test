import platform
import unittest


class RunnerProbe(unittest.TestCase):
    def test_python_runtime(self):
        self.assertGreaterEqual(platform.python_version_tuple(), ("3", "11", "0"))

    def test_basic_execution(self):
        self.assertEqual(2 + 2, 4)


if __name__ == "__main__":
    print(f"PYTHON_VERSION={platform.python_version()}")
    unittest.main(verbosity=2)
