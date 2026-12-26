import { useNavigate } from 'react-router-dom'
import { TopBar } from '../components/ui'

const DATE = 'December 26, 2026'
const Google = ({ children }) => <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer" className="font-semibold text-accent underline">{children}</a>

// Every part: its name, then its paragraphs. A list inside is shown with dots.
const PARTS = [
  ['In short', [
    'Scanimo has no account, no ads and no tracking. Your scans stay on your phone.',
    'Pages leave your phone only when you choose Scan with AI, or when you share or save a file yourself.',
  ]],
  ['On your phone', [
    'Your photos, scans, their text, names, folders and settings are saved in your browser on this phone. We cannot see them.',
    'A backup file has all your scans, but not your Gemini key. It is not locked with a password, so keep it somewhere private.',
  ]],
  ['Camera and photos', [
    'The camera is used only while the scan screen is open. Finding the edges, cleaning the page and checking for text all happen on your phone.',
    'When you upload, the app gets only the photos you pick.',
  ]],
  ['Scan with AI', [
    'The pages you choose go straight from your phone to Google Gemini, with your own Gemini key. They do not pass through us.',
    'With a free key, Google may use your pages to improve its products, and people who work for Google may read them. Do not send IDs, medical papers or anything private.',
    <>Your key is saved only on this phone and is sent only to Google. Read <Google>Google’s terms</Google>.</>,
  ]],
  ['What Scanimo does not do', ['No ads, no selling of data, no tracking and no account.']],
  ['The website', ['Like any website, the company that hosts Scanimo can see your internet address when the app loads.']],
  ['Age', ['You must be 18 or older to use Scan with AI. This is Google’s rule.']],
  ['Deleting your data', [[
    'Scans: delete a page or a scan in the app.',
    'Gemini key: open Settings, AI scan, then Remove API key.',
    'Everything: clear this website’s data in your browser.',
    'Pages already sent to Google follow Google’s rules.',
  ]]],
  ['Where your data is processed', ['Google may process the pages you send in other countries.']],
  ['Terms of use', [[
    'Scan only papers you are allowed to copy, and do not make fake documents.',
    'Scans and AI can have mistakes. Check them against the real paper.',
    'Your scans are only on this phone, so make a backup. A lost phone or a cleared browser means lost scans.',
    'Scanimo is free and given as it is. As far as the law allows, we are not responsible for lost scans or wrong text.',
  ]]],
  ['Changes', ['If this page changes, the date at the top changes too.']],
]

export default function Legal() {
  const go = useNavigate()
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar to="Settings" onBack={() => go('/settings')} />
      <main className="mx-auto w-full max-w-xl px-5 pt-3 pb-14">
        <h1 className="text-[30px] leading-tight font-extrabold tracking-tight">Privacy & Terms</h1>
        <p className="mt-1.5 text-[15px] text-muted">Effective {DATE}</p>
        {PARTS.map(([name, text]) => (
          <section key={name} className="mt-7">
            <h2 className="mb-2 text-xl font-bold tracking-tight">{name}</h2>
            <div className="flex flex-col gap-2.5 text-base leading-relaxed text-muted">
              {text.map((t, i) => (Array.isArray(t) ? <ul key={i} className="flex list-disc flex-col gap-2 pl-5">{t.map((li) => <li key={li}>{li}</li>)}</ul> : <p key={i}>{t}</p>))}
            </div>
          </section>
        ))}
      </main>
    </div>
  )
}
