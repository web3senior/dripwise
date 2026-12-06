import { Reveal, Rise } from 'cube-motion/react'
import { ArrowRightIcon, EyeIcon, HandPalmIcon, NewspaperIcon, ScalesIcon, SealCheckIcon, WalletIcon } from '@phosphor-icons/react/dist/ssr'
import SiteHeader from '@/components/site/SiteHeader'
import SiteFooter from '@/components/site/SiteFooter'
import Button from '@/components/ui/Button'
import DecisionPreviewCard from '@/components/landing/DecisionPreviewCard'
import BacktestChart from '@/components/landing/BacktestChart'
import backtest from '../../backtest/results.json'
import styles from './page.module.scss'

const STEPS = [
  {
    title: 'Read',
    body: 'Every cycle it pulls the price, recent volatility and the latest headlines for each token in your plan.',
    icon: NewspaperIcon,
  },
  {
    title: 'Judge',
    body: 'A language model reads the news and scores it. That score is advice; it never decides an amount on its own.',
    icon: EyeIcon,
  },
  {
    title: 'Size',
    body: 'Plain, tested rules turn price, volatility and sentiment into a size: more on calm dips, less after spikes, nothing on bad news.',
    icon: ScalesIcon,
  },
  {
    title: 'Record',
    body: 'The swap settles, and the inputs, the size and the reason are written to a public Hedera topic.',
    icon: SealCheckIcon,
  },
]

const GUARDRAILS = [
  {
    title: 'A budget, not your wallet',
    body: 'You approve a USDC budget from your own wallet. Dripwise can never spend past it, and you can revoke it in one transaction.',
    icon: WalletIcon,
  },
  {
    title: 'Your signature on big moves',
    body: 'Any buy over your limit becomes a scheduled transaction. Nothing executes until you sign it.',
    icon: HandPalmIcon,
  },
  {
    title: 'Reasoning in public',
    body: 'Each decision is an HCS message: what it saw, what it chose and why. Anyone can audit the record.',
    icon: SealCheckIcon,
  },
]

const LEDGER_SAMPLE = `{
  "token": "HBAR",
  "paidWith": "USDC",
  "price": 0.186,
  "vs7dMean": -0.061,
  "volatility": "low",
  "sentiment": { "score": 0.2, "headline": "Council adds new member" },
  "decision": "buy",
  "multiplier": 1.5,
  "usd": 15,
  "reason": "Calm dip, neutral news",
  "tx": "0.0.0000000@1764849600.000000000"
}`

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className={styles.hero}>
          <Rise targets="children" className={styles.hero__copy}>
            <p className={styles.eyebrow}>Smart DCA agent · Built on Hedera</p>
            <h1 className={styles.hero__title}>
              Buy steadily.
              <br />
              <em>Think</em> every time.
            </h1>
            <p className={styles.hero__lede}>
              Dripwise turns dollars into HBAR on a schedule. It buys with your USDC and decides each amount from price,
              volatility and the news, inside a budget you can take back at any time.
            </p>
            <div className={styles.hero__actions}>
              <Button href="/dashboard" size="lg">
                Open app <ArrowRightIcon size={16} aria-hidden="true" />
              </Button>
              <Button href="#how" size="lg" variant="quiet">
                How it decides
              </Button>
            </div>
          </Rise>
          <Rise className={styles.hero__visual}>
            <DecisionPreviewCard />
          </Rise>
        </section>

        <section id="how" className={styles.section}>
          <header className={styles.section__head}>
            <p className={styles.eyebrow}>How it works</p>
            <h2 className={styles.section__title}>Dollar-cost averaging, with judgment.</h2>
            <p className={styles.section__lede}>
              Plain DCA buys the same amount every time. Dripwise keeps the schedule and changes the amount, so it buys
              more when prices are calm and low and steps back when the news turns.
            </p>
          </header>
          <Reveal as="ol" targets="children" className={styles.steps}>
            {STEPS.map((step, index) => (
              <li key={step.title} className={styles.step}>
                <span className={styles.step__index}>{String(index + 1).padStart(2, '0')}</span>
                <step.icon size={20} className={styles.step__icon} aria-hidden="true" />
                <h3 className={styles.step__title}>{step.title}</h3>
                <p className={styles.step__body}>{step.body}</p>
              </li>
            ))}
          </Reveal>
        </section>

        <section id="guardrails" className={styles.section}>
          <header className={styles.section__head}>
            <p className={styles.eyebrow}>Guardrails</p>
            <h2 className={styles.section__title}>You stay in control of the money.</h2>
          </header>
          <Reveal targets="children" className={styles.guardrails}>
            {GUARDRAILS.map((item) => (
              <article key={item.title} className={styles.guardrail}>
                <item.icon size={22} className={styles.guardrail__icon} aria-hidden="true" />
                <h3 className={styles.guardrail__title}>{item.title}</h3>
                <p className={styles.guardrail__body}>{item.body}</p>
              </article>
            ))}
          </Reveal>
        </section>

        <section id="ledger" className={styles.section}>
          <div className={styles.ledger}>
            <div className={styles.ledger__copy}>
              <p className={styles.eyebrow}>The ledger</p>
              <h2 className={styles.section__title}>Every decision, signed and public.</h2>
              <p className={styles.section__lede}>
                Dripwise writes one message per decision to the Hedera Consensus Service. The record is timestamped,
                ordered and permanent, so you can check its judgment rather than trust it.
              </p>
            </div>
            <Reveal className={styles.ledger__code}>
              <p className={styles.ledger__label}>Sample HCS message</p>
              <pre className="num">{LEDGER_SAMPLE}</pre>
            </Reveal>
          </div>
        </section>

        <section id="backtest" className={styles.section}>
          <header className={styles.section__head}>
            <p className={styles.eyebrow}>Backtest</p>
            <h2 className={styles.section__title}>A year of real prices.</h2>
            <p className={styles.section__lede}>
              The same sizing rules the agent runs, replayed on a year of daily closes against a plain $10-a-day DCA. It
              was a falling year, so both lost money; Dripwise lost less per token by leaning into dips.
            </p>
          </header>
          <BacktestChart results={backtest} />
          <p className={styles.section__fine}>
            Price rules only: there is no archive of what the agent would have read, so news is held neutral. Fees and
            slippage are excluded for both. Dripwise spends more than plain DCA in a falling market, because it buys
            the dips. Past results say little about the future.
          </p>
        </section>

        <section className={styles.cta}>
          <h2 className={styles.cta__title}>
            Start small. <em>Let it think.</em>
          </h2>
          <Button href="/dashboard" size="lg">
            Open app <ArrowRightIcon size={16} aria-hidden="true" />
          </Button>
        </section>
      </main>
      <SiteFooter />
    </>
  )
}
