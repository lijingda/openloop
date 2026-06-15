import { ulid } from "ulid";

export type IdPrefix =
  | "proj"
  | "evt"
  | "op"
  | "sig"
  | "item"
  | "rel"
  | "sr"
  | "ev"
  | "art";

export function makeId(prefix: IdPrefix): string {
  return `${prefix}_${ulid()}`;
}
