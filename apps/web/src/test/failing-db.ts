import { type db as database } from "~/server/db";
import { account } from "~/server/db/schema";

type Database = typeof database;

/** The real database, except that writing the credential fails, inside a
 *  transaction or out: the connection dropping halfway through a change. */
export function failsOnAccountUpdate(db: Database): Database {
  return new Proxy(db, {
    get(target, key) {
      if (key === "update") {
        return (table: Parameters<Database["update"]>[0]) => {
          if (table === account) throw new Error("connection lost");
          return target.update(table);
        };
      }
      if (key === "transaction") {
        return (run: (tx: Database) => Promise<unknown>) =>
          target.transaction((tx) => run(failsOnAccountUpdate(tx as unknown as Database)));
      }
      const value: unknown = Reflect.get(target, key);
      return typeof value === "function" ? (value.bind(target) as unknown) : value;
    },
  });
}
