export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };
export type Obj = Record<string, Json>;

export const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A JSON object from text; any other JSON value reads as `{}`. */
export const parse = (text: string): Obj => {
  const value: unknown = JSON.parse(text);
  return isObj(value) ? value : {};
};
