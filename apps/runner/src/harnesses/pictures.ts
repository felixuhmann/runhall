import type { TurnPicture } from "@company/shared";

/** Pictures with their words, as the parts of a message of a harness. */
export const pictureParts = <Part>(
  pictures: Array<TurnPicture>,
  { text, picture }: { text: (text: string) => Part; picture: (jpeg: string) => Part },
): Array<Part> =>
  pictures.flatMap(({ about, jpeg }) => [text(about), ...(jpeg === null ? [] : [picture(jpeg)])]);

/** A picture as the address that OpenAI takes. */
export const jpegUrl = (jpeg: string) => "data:image/jpeg;base64," + jpeg;
