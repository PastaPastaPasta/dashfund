import { useState, type ReactNode } from 'react';
import { APP_NAME } from '@/config';
import { Icon, type IconName } from './Icon';

const JOURNEY: { icon: IconName; title: string; text: string }[] = [
  { icon: 'wallet', title: 'The donor sends DASH', text: 'From the shielded balance of any wallet. The sender, the amount and the message are encrypted before they leave.' },
  { icon: 'lock', title: 'It crosses the shielded pool', text: 'On the chain it is one sealed note among thousands. Without the viewing key, someone looking at the chain cannot read its amount or its message.' },
  { icon: 'envelope', title: 'It lands in the organizer’s wallet', text: `Directly. ${APP_NAME} never holds the money and takes no fee.` },
  { icon: 'eye', title: 'The page counts it', text: 'The fundraiser’s viewing key opens the amount and the message, in your browser. It cannot open who sent a payment made from a shielded balance.' },
];

/** The four stops a donation makes. The numbering is the order it happens in. */
export function Journey() {
  return (
    <ol className="journey">
      {JOURNEY.map((step, index) => (
        <li key={step.title}>
          <span className="journey-icon"><Icon name={step.icon} size={22} /></span>
          <span className="journey-step num">Step {index + 1}</span>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
        </li>
      ))}
    </ol>
  );
}

export function KeyExplainer() {
  return (
    <div className="keyfacts">
      <div className="keyfacts-col">
        <h3><Icon name="eye" size={20} />Shown on the page</h3>
        <ul>
          <li>Each donation’s amount</li>
          <li>When it arrived</li>
          <li>The donor’s message, if they wrote one</li>
        </ul>
      </div>
      <div className="keyfacts-col">
        <h3><Icon name="eyeOff" size={20} />Stays private</h3>
        <ul>
          <li>Who sent a donation paid from a shielded balance</li>
          <li>Who the organizer pays, when they pay another shielded address</li>
          <li>The organizer’s other wallets</li>
        </ul>
      </div>
    </div>
  );
}

export const FAQ: { question: string; answer: ReactNode }[] = [
  { question: 'How do I donate?', answer: 'Open a fundraiser, press Donate privately, choose an amount and open it in your wallet, or scan the code from your phone. Pay from your wallet’s shielded balance to stay anonymous. There is no account to make.' },
  { question: 'How do I know my donation arrived?', answer: 'On a verified fundraiser it appears in the list of donations about a minute after you send it, with the amount and your message. Your wallet also shows the payment as sent.' },
  { question: 'What does Verified mean?', answer: 'The organizer published a viewing key for the fundraiser’s address. With it, anyone can count the payments that reached that address, so the total on the page is a count, not a claim. Your browser does the counting itself. While it counts, the page may first show the totals the site published when it was last updated, and says so.' },
  { question: 'Are donations really private?', answer: 'The amount, the time and your message are public on a verified fundraiser. Who sent them is not, to anyone, including the organizer. That holds when you pay from your shielded balance. A payment made straight from a public balance or from an exchange can be traced back to it.' },
  { question: 'Can the viewing key move money?', answer: 'No. It cannot spend. It reads what arrives in the organizer’s fundraising wallet, and lets anyone check whether another address belongs to the same shielded balance. When the organizer pays another shielded address, it shows that the wallet spent and how much it kept, because the change comes back to it, but not who was paid. How much was sent can sometimes be worked out from the change. When the organizer moves money in from or out to a regular Dash address, a Platform address or an identity balance, that move is public, and the key shows it was the fundraising wallet.' },
  { question: 'Can a viewing key be taken back?', answer: 'No. Once it is published, anyone who copied it can keep reading incoming payments. That is why an organizer should use a wallet kept for fundraising, never their everyday one.' },
  { question: 'What if a fundraiser turns out to be fake?', answer: 'Report it from its page. A reviewer looks at every report, and a fundraiser that breaks the rules loses its review and disappears from the listings. Payments cannot be reversed, so give to people and projects you have reason to trust.' },
  { question: `Does ${APP_NAME} take a fee?`, answer: `No. Donations go from wallet to wallet and ${APP_NAME} is never in between. The organizer pays a few cents in network fees to publish the fundraiser, and the donor pays the network’s usual payment fee.` },
  { question: 'Where is my data kept?', answer: `${APP_NAME} has no server. Fundraisers are stored on Dash Platform, and your browser reads them from there. Your browser keeps a cache, your light or dark setting, a fundraiser you have started and not yet published, with its viewing key, and, while you are signed in, the key you signed in with.` },
];

export function Faq({ items = FAQ }: { items?: typeof FAQ }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="faq">
      {items.map((item, index) => (
        <div className="faq-item" key={item.question} data-open={open === index}>
          <h3>
            <button type="button" aria-expanded={open === index} aria-controls={`faq-${index}`} onClick={() => setOpen(open === index ? null : index)}>
              <span>{item.question}</span>
              <Icon name="chevronDown" />
            </button>
          </h3>
          <div className="faq-answer" id={`faq-${index}`} role="region" hidden={open !== index}>
            <p>{item.answer}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
