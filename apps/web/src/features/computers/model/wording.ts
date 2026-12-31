import type { WakeProblem } from "@company/shared";

export const wakeProblems: Record<WakeProblem, string> = {
  docker_away:
    "It did not wake up, because Docker does not answer on this server. Whoever runs the server can start it again.",
  docker_slow:
    "It did not wake up, because Docker took longer than two minutes to start it. Try again, or ask whoever runs this server to look at it.",
  no_image:
    "It did not wake up, because the image for computers is missing on this server. Whoever runs the server can build it.",
  too_many_awake:
    "It did not wake up, because as many computers are awake as this server allows. Try again when another one is asleep.",
  failed:
    "It did not wake up. Try again, or ask whoever runs this server to look at the log of the worker.",
};
