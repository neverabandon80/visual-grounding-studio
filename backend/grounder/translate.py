"""caption output -> Korean with Index-Translate-2B.

The sentence in one call, the labels as
one numbered list, the model card's prompt format (one user message, target language named in
Chinese), greedy, repetition_penalty 1.05, output limit min(1024, input tokens x 3 + 32).
torch and transformers are imported inside functions only: test machines and the app image do not have them.
"""

import re

SENTENCE_PROMPT = (
    "请将以下英语文本翻译为韩语，直接输出翻译结果，不要进行任何解释。\n\n{text}"
)
LABELS_PROMPT = (
    "请将以下英语文本翻译成韩语，并且严格遵循所有约束要求。\n\n"
    "【源文】\n{text}\n\n"
    "【约束要求】\n"
    "1. 【硬性要求】保留每行开头的编号，每行一项，行数与源文相同\n\n"
    "只输出译文，不要有任何额外说明。"
)
REPETITION_PENALTY = 1.05
MAX_LIMIT = 1024
NUMBERED = re.compile(r"^\s*(\d+)\s*[.)]\s*(.*?)\s*$")


class TranslationFailed(Exception):
    """The output cannot be used (cut at the limit, empty, numbers not 1..n)."""


def split_labels(output: str, n: int) -> list[str] | None:
    """Numbered lines -> labels; None unless the numbers are exactly 1..n and none is empty."""
    lines = [m for line in output.splitlines() if (m := NUMBERED.match(line))]
    if [int(m[1]) for m in lines] != list(range(1, n + 1)) or not all(
        m[2] for m in lines
    ):
        return None
    return [m[2] for m in lines]


class Translator:
    def __init__(self, model, tokenizer):
        self.model, self.tok = model, tokenizer

    def _generate(self, prompt: str, limit: int) -> tuple[str, int]:
        """One greedy generation, thinking off. Returns the text and the output token count."""
        import torch

        text = self.tok.apply_chat_template(
            [{"role": "user", "content": prompt}],
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=False,
        )
        inputs = self.tok(text, return_tensors="pt").to(self.model.device)
        with torch.inference_mode():
            seq = self.model.generate(
                **inputs,
                max_new_tokens=limit,
                do_sample=False,
                repetition_penalty=REPETITION_PENALTY,
            )
        new = seq[0, inputs["input_ids"].shape[1] :]
        output = self.tok.decode(new, skip_special_tokens=True)
        if "</think>" in output:
            output = output.split("</think>", 1)[1]
        return output.strip().removeprefix("<think>").strip(), int(new.shape[0])

    def _translate(self, template: str, text: str) -> str:
        n_in = len(self.tok(text, add_special_tokens=False)["input_ids"])
        limit = min(MAX_LIMIT, n_in * 3 + 32)
        output, n_out = self._generate(template.format(text=text), limit)
        if n_out >= limit:
            raise TranslationFailed(f"output reached the limit ({limit} tokens)")
        if not output:
            raise TranslationFailed("empty output")
        return output

    def __call__(self, sentence: str, labels: list[str]) -> tuple[str, list[str]]:
        """Korean sentence and labels (same order). Raises when either cannot be used."""
        ko_sentence = self._translate(SENTENCE_PROMPT, sentence) if sentence else ""
        if not labels:
            return ko_sentence, []
        numbered = "\n".join(f"{i}. {label}" for i, label in enumerate(labels, 1))
        ko_labels = split_labels(self._translate(LABELS_PROMPT, numbered), len(labels))
        if ko_labels is None:
            raise TranslationFailed(f"label lines do not match {len(labels)} labels")
        return ko_sentence, ko_labels


def load_translator(model_dir: str) -> Translator:
    """bf16 on cuda:0, next to the grounding model (same loading as the trial)."""
    import torch
    from transformers import AutoTokenizer

    tok = AutoTokenizer.from_pretrained(model_dir)
    try:
        from transformers import AutoModelForCausalLM

        model = AutoModelForCausalLM.from_pretrained(model_dir, dtype=torch.bfloat16)
    except (ValueError, KeyError):
        from transformers import AutoModelForImageTextToText

        model = AutoModelForImageTextToText.from_pretrained(
            model_dir, dtype=torch.bfloat16
        )
    model.to("cuda:0").eval()
    return Translator(model, tok)
