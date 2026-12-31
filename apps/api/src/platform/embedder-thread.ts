import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { Tokenizer } from "@huggingface/tokenizers";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { z } from "zod";

/**
 * Passages of words are shorter. Those full of digits have a token for each and would take four times
 * as long. What is cut off there is still found by its words.
 */
const MOST_TOKENS = 512;
/**
 * Leaves processors to PostgreSQL and to other work. More threads gave little. They wait for work
 * without keeping a processor busy.
 */
const THREADS = {
  intraOpNumThreads: 2,
  extra: { session: { intra_op: { allow_spinning: "0" } } },
};

/**
 * A word that the model knows is one token or a few long ones. What nobody ever wrote, such as
 * "qwxzv", falls into pieces of two letters, and its vector is close to anything. The same goes for
 * codes, so words with a digit do not count. Scripts such as the Chinese have a token for each sign,
 * so this holds only for the Latin one.
 */
const LETTERS_PER_TOKEN = 2.25;
function isReadable(text: string, tokenizer: Tokenizer) {
  const known = tokenizer.encode(text.replaceAll(/\S*\d\S*/gu, " "), {
    add_special_tokens: false,
  });
  const written = known.tokens.map((token) => token.replaceAll(/[^\p{L}]/gu, "")).filter(Boolean);
  const letters = written.join("");
  return (
    letters !== "" &&
    (letters.length >= LETTERS_PER_TOKEN * written.length || !/^\p{Script=Latin}*$/u.test(letters))
  );
}

async function load(folder: string) {
  const json = async (name: string) =>
    z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(await readFile(resolve(folder, name), "utf8")));
  const [session, tokenizer, config] = await Promise.all([
    InferenceSession.create(resolve(folder, "model.onnx"), THREADS),
    json("tokenizer.json"),
    json("tokenizer_config.json"),
  ]);
  return { session, tokenizer: new Tokenizer(tokenizer, config) };
}

const { session, tokenizer } = await load(z.string().parse(workerData));

async function embed(text: string) {
  const { ids: all } = tokenizer.encode(text);
  const ids = all.slice(0, MOST_TOKENS);
  const shape = [1, ids.length];
  const { last_hidden_state: output } = await session.run({
    input_ids: new Tensor("int64", BigInt64Array.from(ids, BigInt), shape),
    attention_mask: new Tensor(
      "int64",
      BigInt64Array.from(ids, () => 1n),
      shape,
    ),
  });
  const data = z.instanceof(Float32Array).parse(output?.data);
  // The mean over the tokens, brought to length 1.
  const size = data.length / ids.length;
  const sums = Array.from({ length: size }, () => 0);
  for (const [index, value] of data.entries()) {
    sums[index % size] = (sums[index % size] ?? 0) + value;
  }
  const length = Math.hypot(...sums);
  return { meaning: sums.map((sum) => sum / length), isReadable: isReadable(text, tokenizer) };
}

parentPort?.on("message", ({ id, text }: { id: number; text: string }) => {
  void embed(text).then(
    (embedded) => parentPort?.postMessage({ id, embedded }),
    (error: unknown) => parentPort?.postMessage({ id, error }),
  );
});
