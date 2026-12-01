import type { Profile, ProfileSectionKey } from "@jobpilot/core";

const TRACK_LABEL = {
  ai_pm: "LLM/AI product PM",
  growth_ecom: "Consumer growth / e-commerce",
  launch_tpm: "Launch / TPM / ops",
} as const;

const Empty = () => (
  <p className="muted small">Nothing yet. Answer the questions below or add a correction.</p>
);
const Id = ({ id }: { id: string }) => <code className="item-id">{id}</code>;

/** Read-only view of one profile section, with item IDs visible (they're what agents cite). */
export function ProfileSection({
  profile,
  section,
}: {
  profile: Profile;
  section: ProfileSectionKey;
}) {
  switch (section) {
    case "summary":
      return profile.summary ? <p>{profile.summary}</p> : <Empty />;
    case "roles":
      return profile.roles.length ? (
        <ul className="plain">
          {profile.roles.map((r) => (
            <li key={r.id}>
              <strong>{r.title}</strong>, {r.company} <Id id={r.id} />
              <div className="muted small">
                {r.start ?? "?"} – {r.end ?? "present"}
                {r.location ? ` · ${r.location}` : ""}
              </div>
              <ul>
                {r.outcomes.map((o) => (
                  <li key={o.id}>
                    {o.text}
                    {o.metric ? <strong> ({o.metric})</strong> : null} <Id id={o.id} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <Empty />
      );
    case "skills":
      return profile.skills.length ? (
        <p className="chips">
          {profile.skills.map((s) => (
            <span key={s.id} className="chip" title={`${s.kind} · ${s.id}`}>
              {s.name}
            </span>
          ))}
        </p>
      ) : (
        <Empty />
      );
    case "star_stories":
      return profile.star_stories.length ? (
        <ul className="plain">
          {profile.star_stories.map((s) => (
            <li key={s.id}>
              <details>
                <summary>
                  <strong>{s.title}</strong> <Id id={s.id} />
                </summary>
                <p className="small">
                  <b>S</b> {s.situation}
                  <br />
                  <b>T</b> {s.task}
                  <br />
                  <b>A</b> {s.action}
                  <br />
                  <b>R</b> {s.result}
                  {s.metrics ? ` (${s.metrics})` : ""}
                </p>
                {s.competencies.length ? (
                  <p className="muted small">{s.competencies.join(" · ")}</p>
                ) : null}
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <Empty />
      );
    case "target_tracks":
      return profile.target_tracks.length ? (
        <ul className="plain">
          {profile.target_tracks.map((t) => (
            <li key={t.track}>
              <strong>{TRACK_LABEL[t.track]}</strong>
              <div className="muted small">
                Level floor: {t.level_floor ?? <em>not set</em>} · Pay floor:{" "}
                {t.pay_floor_usd ? `$${t.pay_floor_usd.toLocaleString("en-US")}` : <em>not set</em>}
                {t.notes ? ` · ${t.notes}` : ""}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty />
      );
    case "locations":
      return (
        <p>
          {profile.locations.allowed.join(" · ") || <em>No locations yet</em>}
          <br />
          <span className="muted small">
            Remote {profile.locations.remote_ok ? "OK" : "not OK"} · relocation{" "}
            {profile.locations.relocation_ok ? "OK" : "not OK"}
          </span>
        </p>
      );
    case "must_haves":
    case "deal_breakers": {
      const items = profile[section];
      return items.length ? (
        <ul>
          {items.map((m) => (
            <li key={m.id}>
              {m.text} <Id id={m.id} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty />
      );
    }
    case "companies":
      return (
        <p className="small">
          Prioritise: {profile.companies.prioritise.join(", ") || "—"}
          <br />
          Avoid: {profile.companies.avoid.join(", ") || "—"}
        </p>
      );
    case "visa_constraints":
      return profile.visa_constraints ? <p>{profile.visa_constraints}</p> : <Empty />;
    case "writing_voice":
      return profile.writing_voice ? <p>{profile.writing_voice}</p> : <Empty />;
  }
}
