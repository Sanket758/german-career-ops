import type { Meta, Profile } from '../types';
import Diagnostics from '../components/Diagnostics';

interface Props {
  profile: Profile | null;
  meta: Meta;
  error: string;
  onToast: (message: string, tone?: 'info' | 'ok' | 'error') => void;
}

function Row({ label, value }: { label: string; value: string | undefined | null }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value && value.trim() ? value : '—'}</dd>
    </>
  );
}

export default function ProfileView({ profile, meta, error, onToast }: Props) {
  const candidate = profile?.candidate || {};
  const targets = profile?.target_roles || {};
  const compensation = profile?.compensation || {};
  const location = profile?.location || {};
  const languages = Array.isArray(profile?.languages) ? profile.languages : [];

  return (
    <>
      {error ? <div className="notice notice--error">{error}</div> : null}
      <div className="panel-grid">
        <section className="panel">
          <div className="panel__head">
            <h2>Candidate</h2>
            <span>config/profile.yml</span>
          </div>
          <dl className="kv">
            <Row label="Name" value={candidate.full_name} />
            <Row label="Email" value={candidate.email} />
            <Row label="Phone" value={candidate.phone} />
            <Row label="Location" value={candidate.location} />
            <Row label="LinkedIn" value={candidate.linkedin} />
            <Row label="GitHub" value={candidate.github} />
          </dl>
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2>Search target</h2>
            <span>{location.country || 'Germany'}</span>
          </div>
          <dl className="kv">
            <Row label="Declared primary" value={targets.declared_primary} />
            <Row
              label="Secondary"
              value={(targets.declared_secondary || []).join(' · ')}
            />
            <Row label="Avoid" value={(targets.declared_avoid || []).join(' · ')} />
            <Row label="Compensation" value={compensation.target_range} />
            <Row label="Walk-away" value={compensation.minimum} />
            <Row label="Visa" value={location.visa_status} />
          </dl>
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2>North-star roles</h2>
            <span>{targets.primary?.length || 0} titles</span>
          </div>
          <div className="kw">
            {(targets.primary || []).map((role) => (
              <span key={role}>{role}</span>
            ))}
          </div>
          {languages.length ? (
            <>
              <div className="section-title">Languages</div>
              {languages.map((language, index) => (
                <div className="country-row" key={index}>
                  <span>{language.language || 'Language'}</span>
                  <span>{language.level || '—'}</span>
                </div>
              ))}
            </>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2>Pipeline health</h2>
            <span>live file reads</span>
          </div>
          <div className="country-row">
            <span>Evaluated reports</span>
            <span>{meta.counts.evaluated}</span>
          </div>
          <div className="country-row">
            <span>Tracker rows</span>
            <span>{meta.counts.tracked}</span>
          </div>
          <div className="country-row">
            <span>Applications sent</span>
            <span>{meta.counts.sent}</span>
          </div>
          <div className="country-row">
            <span>Latest scan</span>
            <span>{meta.latestScan?.date || '—'}</span>
          </div>
          <div className="country-row">
            <span>Scans on disk</span>
            <span>{meta.scans.length}</span>
          </div>
        </section>

        <section className="panel panel--wide">
          <div className="panel__head">
            <h2>Where the files live</h2>
            <span>read live on every request</span>
          </div>
          <dl className="kv">
            <dt>Reports</dt>
            <dd>{meta.reportsFolder}/</dd>
            <dt>Application files</dt>
            <dd>{meta.outputFolder}/</dd>
            <dt>Tracker</dt>
            <dd>data/applications.md</dd>
            <dt>Job descriptions</dt>
            <dd>data/job-descriptions/</dd>
            <dt>Daily scans</dt>
            <dd>data/daily-scans/</dd>
          </dl>
        </section>

        <Diagnostics onToast={onToast} />
      </div>
    </>
  );
}
