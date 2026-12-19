import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { credits } from '../ui.js';
import { currentUrl } from '../media.js';
import { Icon } from '../icons.jsx';
import { Sheet } from '../components/Sheet.jsx';

// wallet_page.dart AuthorDashboardPage: balance, the records, daily stats
// and the author's publications. Money actions (withdraw, refunds, identity
// and tax details, monthly plans) stay in the app, so they are greyed out.
async function loadDashboard() {
  const now = new Date();
  const { data, error } = await sb.rpc('get_author_dashboard', { p_year: now.getFullYear(), p_month: now.getMonth() + 1, p_utc_offset: -now.getTimezoneOffset() });
  if (error) throw error;
  return data || {};
}

const two = n => String(n).padStart(2, '0');
const stamp = raw => { const d = new Date(raw); return isNaN(d) ? '—' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}  ${two(d.getHours())}:${two(d.getMinutes())}`; };
function holdLeft(availableAt) {
  const until = new Date(availableAt || '');
  if (isNaN(until)) return null;
  const left = until - Date.now();
  if (left <= 0) return null;
  const minutes = Math.ceil(left / 60000);
  if (minutes >= 1440) return t('earningOnHoldDaysHours', { days: String(Math.floor(minutes / 1440)), hours: String(Math.floor(minutes / 60) % 24) });
  return t('earningOnHoldHoursMinutes', { hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) });
}

// AuthorDailyCreationHeatmap: one square per day, purple by words/pictures.
function Heatmap({ initial }) {
  const now = new Date();
  const [ym, setYm] = useState([now.getFullYear(), now.getMonth() + 1]);
  const [days, setDays] = useState(() => (initial ? parse(initial) : null));
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(() => new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  const [picking, setPicking] = useState(null);
  function parse(rows) { return (rows || []).filter(r => r?.day).map(r => ({ day: new Date(`${String(r.day).slice(0, 10)}T00:00:00`), words: Number(r.word_count) || 0, images: Number(r.image_count) || 0 })); }
  const load = async ([y, m]) => {
    setDays(null); setFailed(false);
    const { data, error } = await sb.rpc('get_author_daily_creation_stats', { target_year: y, target_month: m, target_utc_offset_minutes: -new Date().getTimezoneOffset() });
    if (error) { setDays([]); setFailed(true); return; }
    setDays(parse(data));
  };
  useEffect(() => { if (!initial) load(ym); }, []);
  const same = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const stat = (days || []).find(d => same(d.day, selected));
  const level = d => Math.min(1, Math.max(d.words / 10000, d.images / 100));
  const color = d => {
    const v = level(d);
    if (v <= 0) return '#ededf0';
    const k = 0.18 + v * 0.82;
    const mix = (a, b) => Math.round(a + (b - a) * k);
    return `rgb(${mix(255, 187)},${mix(255, 105)},${mix(255, 251)})`;
  };
  const leading = (new Date(ym[0], ym[1] - 1, 1).getDay() + 6) % 7;
  const choose = () => {
    const [y, m] = picking;
    setPicking(null);
    if (y === ym[0] && m === ym[1]) return;
    setYm([y, m]);
    setSelected(y === now.getFullYear() && m === now.getMonth() + 1 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : new Date(y, m - 1, 1));
    load([y, m]);
  };
  return (
    <div class="heatmap">
      <div class="heatmap-head">
        <strong>{t('dailyStats')}</strong>
        <span class="spacer" />
        <button onClick={() => setPicking([...ym])}>{t('yearMonthLabel', { year: String(ym[0]), month: String(ym[1]) })}<Icon name="expandMore" size={16} color="rgba(0,0,0,.54)" /></button>
      </div>
      {!days ? <div class="heatmap-loading"><span class="spinner small" /></div>
        : failed ? <div class="heatmap-failed">{t('statsLoadFailed')}<button onClick={() => load(ym)}>{t('retryAction')}</button></div>
        : days.length > 0 && (
          <div class="heatmap-grid">
            {Array.from({ length: leading }, (_, i) => <span key={`e${i}`} />)}
            {/* Each square shows its date, as in the app: white on dark purple,
                bold for the chosen day. */}
            {days.map(d => {
              const on = same(d.day, selected);
              return (
                <button key={d.day.toISOString()} class={on ? 'on' : ''} aria-label={d.day.toDateString()} onClick={() => setSelected(d.day)}
                  style={{ background: color(d), color: level(d) > 0.45 ? '#fff' : on ? '#000' : 'rgba(0,0,0,.54)' }}>{d.day.getDate()}</button>
              );
            })}
          </div>
        )}
      <div class="heatmap-day">{same(selected, now) ? t('todayLabel') : t('selectedDateLabel', { year: String(selected.getFullYear()), month: String(selected.getMonth() + 1), day: String(selected.getDate()) })}</div>
      <div class="heatmap-details">
        <div><span>{t('wordsWrittenLabel')}</span><b>{stat?.words || 0}<small> {t('unitWords')}</small></b></div>
        <div><span>{t('imagesPostedLabel')}</span><b>{stat?.images || 0}<small> {t('unitImages')}</small></b></div>
      </div>
      {picking && (
        <Sheet title={t('chooseMonth')} onClose={() => setPicking(null)} onConfirm={choose} confirmLabel={t('ok')}>
          <div class="month-picker">
            <div>{Array.from({ length: 10 }, (_, i) => now.getFullYear() - i).map(y => <button key={y} class={y === picking[0] ? 'on' : ''} onClick={() => setPicking([y, picking[1]])}>{t('yearChipLabel', { year: String(y) })}</button>)}</div>
            <div>{Array.from({ length: 12 }, (_, i) => i + 1).map(m => <button key={m} class={m === picking[1] ? 'on' : ''} onClick={() => setPicking([picking[0], m])}>{t('monthChipLabel', { month: String(m) })}</button>)}</div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export default function Dashboard({ view }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { loadDashboard().then(setData).catch(() => setFailed(true)); }, []);
  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!data) return <div class="page-loading"><span class="spinner" /></div>;

  if (view === 'earnings') {
    const earnings = data.earnings || [];
    return (
      <div class="dashboard-page">
        <h1 class="page-title">{t('earningsRecords')}</h1>
        {!earnings.length ? <p class="empty">{t('noEarningsRecords')}</p> : earnings.map((e, i) => {
          const refunded = e.is_refunded === true;
          const left = holdLeft(e.available_at);
          return (
            <div class={`earning-row${refunded ? ' refunded' : ''}`} key={e.id || i}>
              <div class="earning-main">
                <div class="earning-name">{e.target_name || t('contentEarnings')}</div>
                {!refunded && e.refund_pending === true ? <div class="earning-sub">{t('earningFrozenRefundPending')}</div>
                  : !refunded && left ? <div class="earning-sub">{t('earningAvailableIn', { time: left })}</div>
                  : refunded ? <div class="earning-sub">{t('statusRefunded')}</div> : null}
                <div class="earning-sub">{stamp(e.created_at)}</div>
              </div>
              <div class="earning-amount">+{credits(e.amount || 0)}</div>
            </div>
          );
        })}
      </div>
    );
  }

  const counts = new Map((data.subscription_counts || []).map(r => [String(r.publication_id), Number(r.subscription_count) || 0]));
  const row = (label, href) => href
    ? <a class="dash-row" href={href}><span>{label}</span><Icon name="chevronRight" size={20} color="rgba(0,0,0,.54)" /></a>
    : <div class="dash-row off"><span>{label}</span><Icon name="chevronRight" size={20} color="#c4c4c4" /></div>;
  const frozen = Number(data.frozen_balance || 0);
  return (
    <div class="dashboard-page">
      <h1 class="page-title">{t('authorDashboard')}</h1>
      <div class="dash-balance">
        <div class="dash-total">{credits(data.balance || 0)}</div>
        <div class="dash-available">{t('authorAvailableEarnings', { amount: credits(data.available_balance || 0) })}</div>
        {frozen > 0 && <div class="dash-hold">{t('authorEarningsOnHold', { amount: credits(frozen), hours: String(data.hold_hours || 240) })}</div>}
      </div>
      {row(t('earningsRecords'), '#/dashboard/earnings')}
      {row(t('withdrawAction'))}
      {row(t('refundProcessing'))}
      {row(t('identityProfile'))}
      {row(t('monthlyPlanManagement'))}
      <div class="dash-heatmap"><Heatmap initial={data.daily_stats} /></div>
      {/* Item 360: Create publication sits right of the Publications title. */}
      <div class="dash-section-row">
        <h2 class="dash-section">{t('publication')}</h2>
        <a class="dash-create" href="#/create/publication">{t('createNewPublication')}</a>
      </div>
      {(data.publications || []).map(p => {
        const cover = p.cover_image_url && !p.cover_image_deleted ? currentUrl(p.cover_image_url) : null;
        return (
          <a class="dash-pub" key={p.id} href={`#/publication/${p.id}/manage`}>
            <span class="dash-cover">{cover && <img src={cover} alt="" loading="lazy" />}</span>
            <span class="dash-pub-text">
              <span class="dash-pub-title">{p.title || ''}</span>
              {p.is_creator !== false && <span class="dash-pub-sub">{t('subscriptionCount', { count: counts.get(String(p.id)) || 0 })}</span>}
            </span>
            <Icon name="chevronRight" size={20} color="rgba(0,0,0,.54)" />
          </a>
        );
      })}
    </div>
  );
}
