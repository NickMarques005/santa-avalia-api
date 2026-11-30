// src/resources/utils/formatEntityId.ts
type AnyObj = Record<string, any>;

export type FormatOpts = {
  removeV?: boolean;      // remove __v
  dateToIso?: boolean;    // converte Date -> ISO string
  deep?: boolean;         // aplica recursivamente em sub-objetos / arrays
};

/* Helpers internos */
function toPlainObject(maybeDoc: AnyObj): AnyObj {
  if (!maybeDoc || typeof maybeDoc !== "object") return maybeDoc;
  // mongoose Document -> toObject preferred
  if (typeof (maybeDoc as any).toObject === "function") {
    try {
      return (maybeDoc as any).toObject();
    } catch {
      // fallback
    }
  }
  return { ...(maybeDoc as AnyObj) };
}

/** Detecta se é um BSON ObjectId (mongo) de forma segura */
function isBsonObjectId(v: any): boolean {
  if (!v || typeof v !== "object") return false;
  // driver Node Mongo / mongoose objectId normalmente tem toHexString
  if (typeof v.toHexString === "function") return true;
  // alguns objetos podem ter _bsontype === "ObjectID"
  if (v._bsontype === "ObjectID") return true;
  return false;
}

function convertValue(v: any, opts: FormatOpts): any {
  if (v == null) return v;

  // Datas
  if (opts.dateToIso && v instanceof Date) return v.toISOString();

  // BSON ObjectId -> string
  if (isBsonObjectId(v)) {
    // prefer toHexString, fallback to toString()
    try {
      return typeof v.toHexString === "function" ? v.toHexString() : String(v);
    } catch {
      return String(v);
    }
  }

  // Arrays
  if (Array.isArray(v)) {
    if (!opts.deep) return v.slice(); // shallow copy
    return v.map((x) => convertValue(x, opts));
  }

  // Objetos
  if (typeof v === "object") {
    if (!opts.deep) return v;
    return convertObject(v, opts);
  }

  // primitivos
  return v;
}

function convertObject(obj: AnyObj, opts: FormatOpts): AnyObj {
  const plain = toPlainObject(obj);
  const out: AnyObj = {};

  // map _id -> id (prioritário)
  if (Object.prototype.hasOwnProperty.call(plain, "_id")) {
    const rawId = plain._id;
    if (rawId != null) {
      if (isBsonObjectId(rawId)) {
        out.id = typeof rawId.toHexString === "function" ? rawId.toHexString() : String(rawId);
      } else {
        out.id = rawId && typeof rawId.toString === "function" ? rawId.toString() : String(rawId);
      }
    } else {
      out.id = rawId;
    }
  }

  for (const key of Object.keys(plain)) {
    if (key === "_id") continue;
    if (opts.removeV && key === "__v") continue;

    const val = plain[key];
    out[key] = convertValue(val, opts);
  }

  return out;
}

/**
 * formatEntityId
 * - input: documento mongoose / plain object / array
 * - opts.default = { removeV: true, dateToIso: true, deep: false }
 */
export function formatEntityId<T = any>(
  input: any,
  opts: FormatOpts = { removeV: true, dateToIso: true, deep: false }
): T | T[] | null {
  if (input == null) return null;
  if (Array.isArray(input)) {
    return input.map((i) => convertObject(i, opts)) as unknown as T[];
  }
  return convertObject(input, opts) as unknown as T;
}

export default formatEntityId;