import ai21 from "@lobehub/icons-static-svg/icons/ai21.svg";
import arcee from "@lobehub/icons-static-svg/icons/arcee.svg";
import baidu from "@lobehub/icons-static-svg/icons/baidu.svg";
import bytedance from "@lobehub/icons-static-svg/icons/bytedance.svg";
import claude from "@lobehub/icons-static-svg/icons/claude.svg";
import cohere from "@lobehub/icons-static-svg/icons/cohere.svg";
import deepseek from "@lobehub/icons-static-svg/icons/deepseek.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini.svg";
import gemma from "@lobehub/icons-static-svg/icons/gemma.svg";
import grok from "@lobehub/icons-static-svg/icons/grok.svg";
import ibm from "@lobehub/icons-static-svg/icons/ibm.svg";
import kimi from "@lobehub/icons-static-svg/icons/kimi.svg";
import liquid from "@lobehub/icons-static-svg/icons/liquid.svg";
import meta from "@lobehub/icons-static-svg/icons/meta.svg";
import microsoft from "@lobehub/icons-static-svg/icons/microsoft.svg";
import minimax from "@lobehub/icons-static-svg/icons/minimax.svg";
import mistral from "@lobehub/icons-static-svg/icons/mistral.svg";
import nova from "@lobehub/icons-static-svg/icons/nova.svg";
import nvidia from "@lobehub/icons-static-svg/icons/nvidia.svg";
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import openrouter from "@lobehub/icons-static-svg/icons/openrouter.svg";
import perplexity from "@lobehub/icons-static-svg/icons/perplexity.svg";
import qwen from "@lobehub/icons-static-svg/icons/qwen.svg";
import stepfun from "@lobehub/icons-static-svg/icons/stepfun.svg";
import tencent from "@lobehub/icons-static-svg/icons/tencent.svg";
import upstage from "@lobehub/icons-static-svg/icons/upstage.svg";
import xiaomi from "@lobehub/icons-static-svg/icons/xiaomimimo.svg";
import zai from "@lobehub/icons-static-svg/icons/zai.svg";
import { Cpu } from "lucide-react";

/** The first match wins, so a model trained from another one stands above it. */
const makers: Array<[RegExp, string]> = [
  [/deepseek/u, deepseek],
  [/nemotron|nvidia/u, nvidia],
  [/claude|anthropic/u, claude],
  [/gemma/u, gemma],
  [/gemini|google/u, gemini],
  [/openai|gpt|\bo[1-9]\b/u, openai],
  [/mi[sx]tral|codestral|devstral|magistral/u, mistral],
  [/qwen|qwq/u, qwen],
  [/grok|x-ai/u, grok],
  [/kimi|moonshot/u, kimi],
  [/\bglm|z-ai|zhipu/u, zai],
  [/minimax/u, minimax],
  [/cohere|command-/u, cohere],
  [/\bphi-|microsoft/u, microsoft],
  [/\bnova-|amazon/u, nova],
  [/sonar|perplexity/u, perplexity],
  [/jamba|ai21/u, ai21],
  [/granite|ibm/u, ibm],
  [/ernie|baidu/u, baidu],
  [/doubao|bytedance|\bseed-/u, bytedance],
  [/hunyuan|tencent/u, tencent],
  [/mimo|xiaomi/u, xiaomi],
  [/\bstep-|stepfun/u, stepfun],
  [/arcee/u, arcee],
  [/\blfm|liquid/u, liquid],
  [/solar|upstage/u, upstage],
  [/llama/u, meta],
  [/openrouter/u, openrouter],
];

/** The mark of whoever made a model, told from its name. */
export function ModelIcon({ name }: { name: string }) {
  const lowered = name.toLowerCase();
  const icon = makers.find(([pattern]) => pattern.test(lowered))?.[1];
  return icon ? (
    <span
      aria-hidden
      className="size-4 shrink-0 bg-current mask-contain mask-center mask-no-repeat"
      style={{ maskImage: `url("${icon}")` }}
    />
  ) : (
    <Cpu aria-hidden className="size-4 shrink-0" />
  );
}
