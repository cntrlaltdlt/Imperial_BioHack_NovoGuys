from novoguys.images import Peak, Spectrum
from novoguys.molecules import cosine_similarity
from novoguys.pipeline import build_parser


def test_cli_builds():
    assert build_parser().parse_args(["check"]).command == "check"


def test_cosine_identical_is_one():
    s = Spectrum("a", [Peak(100.0, 50.0), Peak(150.05, 100.0)])
    assert abs(cosine_similarity(s, s) - 1.0) < 1e-9


def test_cosine_disjoint_is_zero():
    a = Spectrum("a", [Peak(100.0, 50.0)])
    b = Spectrum("b", [Peak(200.0, 50.0)])
    assert cosine_similarity(a, b) == 0.0
