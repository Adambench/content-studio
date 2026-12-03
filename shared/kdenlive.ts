/** What a Kdenlive project is made of (the server makes the parts, `cs gr kdenlive` writes the project on the laptop). Times are frames at 30 a second. */
export type KdenliveItem = {
  file: string;
  at: number;
  in: number;
  len: number;
  fileLen: number;
  /** It fades in over the end of the one before it: they overlap by twice this. */
  fade?: number;
};
export type KdenliveParts = {
  title: string;
  /** The voice job that made them: the same one needs no new project. */
  made: string;
  total: number;
  voice: KdenliveItem;
  shots: KdenliveItem[];
  cards: KdenliveItem[];
  /** The captions, as a subtitle file (ASS). */
  captions: string;
};
