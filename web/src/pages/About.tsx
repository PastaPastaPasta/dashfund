import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { APP_NAME, CONTACT_EMAIL, SOURCE_URL } from '@/config';

export function About() {
  return (
    <div className="container page narrow prose">
      <header className="page-head">
        <h1>Private giving, checked by people</h1>
        <p className="lede">{APP_NAME} helps people raise DASH for projects and for personal needs. Donors who pay from a shielded balance stay anonymous. Organizers can prove what they raised with a read-only key. A person reads every fundraiser before it is listed.</p>
      </header>

      <section>
        <h2>Nobody holds your money</h2>
        <p>A donation goes from the donor’s wallet to the organizer’s wallet. {APP_NAME} is a page that helps the two find each other: it has no account for your funds, no access to them, and no fee.</p>
        <p>It has no server either. Fundraisers are stored on Dash Platform, and your browser reads them from the network directly. If this site disappeared tomorrow, every fundraiser would still be there for another site to show.</p>
      </section>

      <section>
        <h2>How fundraisers are reviewed</h2>
        <p>Payments cannot be reversed, so the check comes before a fundraiser is listed, not after.</p>
        <ul className="checklist checklist-open">
          <li data-done="true"><Icon name="check" size={16} /><span><strong>A person reads it.</strong> It has to follow the rules: nothing illegal, no hate, no weapons, no scams, nobody impersonated.</span></li>
          <li data-done="true"><Icon name="check" size={16} /><span><strong>The address belongs to the key.</strong> Checked by software when the fundraiser is created, and again by every donor’s browser before it shows the address.</span></li>
          <li data-done="true"><Icon name="check" size={16} /><span><strong>One address, one fundraiser.</strong> If two fundraisers name the same address, only one of them shows a total.</span></li>
          <li data-done="true"><Icon name="check" size={16} /><span><strong>The organizer can read the wallet.</strong> A reviewer may send a small test payment with a code in its message and ask the organizer to read it back.</span></li>
        </ul>
        <p>Depending on the fundraiser, a reviewer may also talk to the organizer or look at evidence such as a clinic’s estimate or a project’s repository. Those checks are listed on a fundraiser’s page only when they were really done: open “Reviewed by {APP_NAME}” on any fundraiser to see exactly what was checked.</p>
        <p>An approval covers the version the reviewer read. If the organizer edits the fundraiser afterwards, it leaves the listings until it has been read again.</p>
      </section>

      <section>
        <h2>What “Verified” means</h2>
        <p>A verified fundraiser published an incoming viewing key. With it, anyone can count the donations arriving at the fundraiser’s address, and your browser does exactly that each time you open the page. On a first visit the page shows the totals this site last published while your browser counts them again, then replaces them with its own count. The key cannot move money, and it does not show who the organizer pays from one shielded address to another.</p>
        <p><Link to="/how-it-works#viewing-keys">More about viewing keys</Link></p>
      </section>

      <section>
        <h2>Reports</h2>
        <p>Anyone signed in can report a fundraiser from its page. A reviewer reads every report. A fundraiser that breaks the rules loses its review and leaves the listings; its page then carries a warning. Because payments cannot be reversed, donations cannot be refunded by anyone but the organizer.</p>
      </section>

      {CONTACT_EMAIL || SOURCE_URL ? (
        <section>
          <h2>Contact</h2>
          {CONTACT_EMAIL ? <p>Questions and security issues: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p> : null}
          {SOURCE_URL ? <p>The code is open: <a href={SOURCE_URL} rel="noopener noreferrer" target="_blank">read it or run your own copy</a>.</p> : null}
        </section>
      ) : null}
    </div>
  );
}
