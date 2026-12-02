import { Avatar } from "@/components/ui/Avatar";
import { TD, TH } from "@/components/ui/Table";
import { employeeIdOf, userName, type ByAt } from "@/domain/selectors";
import { dateTime, relative } from "@/lib/format";
import type { Database } from "@/types/domain";

/**
 * The people & time columns every order / request table shares:
 * Created by · Requested by · Updated by · Created at · Requested at.
 */
export type PeopleColumns = { created: ByAt; requested?: ByAt; updated: ByAt };

export function PeopleHeads() {
  return (
    <>
      <TH>Created by</TH>
      <TH>Requested by</TH>
      <TH>Updated by</TH>
      <TH>Created at</TH>
      <TH>Requested at</TH>
    </>
  );
}

export function PeopleCells({ db, created, requested, updated }: PeopleColumns & { db: Database }) {
  return (
    <>
      <PersonCell db={db} id={created.by} />
      <PersonCell db={db} id={requested?.by} />
      <PersonCell db={db} id={updated.by} sub={relative(updated.at)} />
      <TimeCell at={created.at} />
      <TimeCell at={requested?.at} />
    </>
  );
}

/** Avatar, name and staff number (or a caption such as "2h ago"). */
export function PersonCell({ db, id, sub }: { db: Database; id?: string; sub?: string }) {
  if (!id) return <TD className="text-ink-400">—</TD>;
  const name = userName(db, id);
  return (
    <TD>
      <div className="flex items-center gap-2.5 whitespace-nowrap">
        <Avatar name={name} size="sm" />
        <div>
          <p className="font-medium text-ink-800">{name}</p>
          <p className="font-mono text-[11px] tracking-tight text-ink-400">{sub ?? (employeeIdOf(db, id) || "—")}</p>
        </div>
      </div>
    </TD>
  );
}

export function TimeCell({ at }: { at?: string }) {
  if (!at) return <TD className="text-ink-400">—</TD>;
  return (
    <TD className="whitespace-nowrap">
      <p className="text-ink-700">{dateTime(at)}</p>
      <p className="text-caption">{relative(at)}</p>
    </TD>
  );
}
