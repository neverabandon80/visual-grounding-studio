"""grounder.translate without a model: prompts, limit, truncation, label lines."""

import pytest

from grounder import translate as tr


class FakeTokenizer:
    def __call__(self, text, add_special_tokens=False):
        return {"input_ids": text.split()}


class Scripted(tr.Translator):
    """Answers from a list instead of generating; records the prompts and limits."""

    def __init__(self, *answers):
        super().__init__(model=None, tokenizer=FakeTokenizer())
        self.answers, self.calls = list(answers), []

    def _generate(self, prompt, limit):
        self.calls.append((prompt, limit))
        return self.answers.pop(0)


def test_sentence_and_labels():
    t = Scripted(("작은 개가 있다.", 4), ("1. 개\n2. 나무", 6))
    assert t("A small dog.", ["dog", "tree"]) == ("작은 개가 있다.", ["개", "나무"])
    (p1, limit1), (p2, _) = t.calls
    assert p1 == tr.SENTENCE_PROMPT.format(text="A small dog.")
    assert p1.startswith("请将以下英语文本翻译为韩语")
    assert limit1 == 3 * 3 + 32  # three words in, by the fake tokenizer
    assert "【源文】\n1. dog\n2. tree\n" in p2 and "【硬性要求】" in p2


def test_limit_is_capped():
    t = Scripted(("번역", 1))
    t("word " * 2000, [])
    assert t.calls[0][1] == tr.MAX_LIMIT


@pytest.mark.parametrize(
    "answers",
    [
        [("잘린 번역", 3 * 2 + 32)],  # reached the limit
        [("", 1)],
        [("번역", 1), ("1. 개", 2)],  # one line for two labels
        [("번역", 1), ("1. 개\n3. 나무", 2)],
        [("번역", 1), ("1. 개\n2.", 2)],
    ],
)
def test_unusable_output_fails(answers):
    with pytest.raises(tr.TranslationFailed):
        Scripted(*answers)("A dog.", ["dog", "tree"])


def test_no_sentence_no_labels():
    t = Scripted()
    assert t("", []) == ("", []) and t.calls == []


def test_split_labels_tolerates_spacing_and_parens():
    assert tr.split_labels(" 1) 개 \n\n2.나무", 2) == ["개", "나무"]
