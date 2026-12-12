import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { Faq, Journey, KeyExplainer } from '@/components/Sections';
import { APP_NAME, TESTNET } from '@/config';

export function HowItWorks() {
  return (
    <>
      <div className="container page narrow">
        <header className="page-head">
          <h1>How privacy works here</h1>
          <p className="lede">A donation on {APP_NAME} is a shielded Dash payment. The chain proves it happened and, when it is paid from a shielded balance, hides who made it. The fundraiser’s viewing key then lets everyone see how much arrived and what the donor wrote.</p>
        </header>
      </div>

      <section className="night">
        <div className="container">
          <header className="night-head">
            <h2>How a donation travels</h2>
            <p>Four stops, wallet to wallet. {APP_NAME} is not one of them.</p>
          </header>
          <Journey />
        </div>
      </section>

      <div className="container page narrow prose">
        <section id="viewing-keys">
          <h2>Viewing keys</h2>
          <p>A shielded address comes with a set of keys. One of them, the incoming viewing key, can read what the wallet’s shielded balance receives. It cannot spend. An organizer who publishes it lets every visitor’s browser count the donations for itself, so the total on the page is not something anyone has to take on trust. Counting takes a few seconds on a first visit; until it is done, the page shows the totals this site last published and says that it is checking them.</p>
          <KeyExplainer />
          <div className="notice notice-caution">
            <Icon name="alert" />
            <div>
              <strong>Know this before publishing one.</strong> The key shows every payment the wallet’s shielded balance receives, not only donations to one address, and with them when the wallet spends and how much it keeps, which can be enough to work out how much it sent. Moving money into the shielded balance from a regular Dash address, a Platform address or an identity balance, or out to one, is public, and the key shows it was this wallet. The key also shows which addresses belong to the same shielded balance, so anyone who has another of them can tell it is the fundraiser’s. So use a wallet kept for fundraising. And a key cannot be taken back once it is public.
            </div>
          </div>
        </section>

        <section>
          <h2>For donors</h2>
          <ul className="bullets">
            <li><strong>Pay from your shielded balance.</strong> Move DASH into it first if you need to. A payment made straight from a public balance, or from an exchange, can be traced back to that balance.</li>
            <li><strong>Leave some time between the two.</strong> Moving an unusual amount into your shielded balance and donating the same amount a minute later is a pattern someone could notice.</li>
            <li><strong>Keep the message general.</strong> It is shown to everyone. Don’t sign it.</li>
            <li><strong>Check who you are giving to.</strong> A review means a person read the fundraiser. It does not make it risk-free, and payments cannot be reversed.</li>
          </ul>
        </section>

        <section>
          <h2>For organizers</h2>
          <ul className="bullets">
            <li><strong>Sign in with your Dash wallet.</strong> Your wallet adds a key to your identity that can only manage your fundraisers here, with a spending limit and an end date. {APP_NAME} never sees your other keys.</li>
            <li><strong>Use the fundraising address your wallet gives you.</strong> In DashPay Desktop it is under Receive, Shielded, “Fundraising address and viewing key”.</li>
            <li><strong>The money is yours the moment it arrives.</strong> It is in your wallet, not here. There is nothing to withdraw and no fee.</li>
            <li><strong>Edits go back to review.</strong> A review covers the exact version a reviewer read. Changing the story or the address sends the fundraiser back to the queue.</li>
          </ul>
          <p><Link className="btn" to="/start">Start a fundraiser</Link></p>
        </section>

        <section>
          <h2>What a verified total proves</h2>
          <p>It proves that those payments reached that address. It does not prove who sent them: an organizer could pay their own address. Read the story, look at the review, and judge the total as one piece of evidence among several.</p>
          {TESTNET ? <p className="muted">This site runs on the Dash test network. The DASH on it has no value.</p> : null}
        </section>

        <section id="faq">
          <h2>Questions, answered</h2>
          <Faq />
        </section>
      </div>
    </>
  );
}
