import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { tallyStore } from '@/data/tallies';
import { countable } from '@/data/tallystore';
import type { Campaign } from '@/data/types';
import { utf8Length } from '@/lib/bytes';
import { dashDecimal, formatDash, parseDash } from '@/lib/format';
import { checkView, keyFingerprint, useViewerReady } from '@/lib/viewer';
import { CopyButton } from './CopyButton';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

const PRESETS = ['0.1', '0.5', '1', '5'];
/** What every wallet can carry in a shielded payment's memo. */
const MESSAGE_BYTES = 32;

/** The link a wallet opens to pay `address`: the amount in DASH and the message as the payment's memo. */
function paymentLink(address: string, credits: bigint | null, message: string): string {
  const query: string[] = [];
  if (credits && credits > 0n) query.push(`amount=${dashDecimal(credits)}`);
  if (message.trim()) query.push(`memo=${encodeURIComponent(message.trim())}`);
  return `dash:${address}${query.length ? `?${query.join('&')}` : ''}`;
}

interface DonateDialogProps {
  campaign: Campaign;
  /** False while `campaign` is a remembered copy: paying waits until it is read from the network again. */
  checked: boolean;
  checkFailed: boolean;
  onRetry(): void;
  open: boolean;
  onClose(): void;
}

export function DonateDialog({ campaign, checked, checkFailed, onRetry, open, onClose }: DonateDialogProps) {
  const [choice, setChoice] = useState('1');
  const [other, setOther] = useState('');
  const [message, setMessage] = useState('');
  const [qr, setQr] = useState('');
  const [showQr, setShowQr] = useState(false);

  const credits = parseDash(choice === 'other' ? other : choice);
  const amountError = choice === 'other' && other.trim() !== '' && (!credits || credits <= 0n);
  const messageBytes = utf8Length(message.trim());
  const messageTooLong = messageBytes > MESSAGE_BYTES;
  const link = paymentLink(campaign.address, credits, messageTooLong ? '' : message);
  const ready = checked && Boolean(credits && credits > 0n) && !messageTooLong;

  const viewerReady = useViewerReady();
  const hasKey = countable(campaign);
  const check = useMemo(() => {
    if (!viewerReady || !hasKey || !campaign.viewingKey) return null;
    return checkView(campaign.viewingKey, campaign.address) === null ? keyFingerprint(campaign.viewingKey) : null;
  }, [campaign, hasKey, viewerReady]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    QRCode.toString(link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then((svg) => {
      if (current) setQr(svg);
    });
    return () => {
      current = false;
    };
  }, [open, link]);

  const close = () => {
    onClose();
    void tallyStore.refresh();
  };

  return (
    <Dialog open={open} onClose={close} title="Donate privately" subtitle={campaign.title} size="lg">
      <div className="donate">
        <fieldset className="donate-amounts">
          <legend className="field-label">Amount in DASH</legend>
          <div className="amounts">
            {PRESETS.map((preset) => (
              <button key={preset} type="button" aria-pressed={choice === preset} onClick={() => setChoice(preset)}>{preset}</button>
            ))}
            <input
              className="amounts-other num"
              inputMode="decimal"
              placeholder="Other"
              aria-label="Other amount in DASH"
              aria-invalid={amountError}
              data-chosen={choice === 'other'}
              value={other}
              onFocus={() => setChoice('other')}
              onChange={(event) => {
                setChoice('other');
                setOther(event.target.value);
              }}
            />
          </div>
        </fieldset>

        {checkFailed ? (
          <div className="notice notice-caution">
            <Icon name="alert" />
            <div>
              <strong>Could not reach Dash Platform.</strong> This is the fundraiser as you last saw it. Its address is shown once it has been read again.{' '}
              <button type="button" className="link-btn" onClick={onRetry}>Try again</button>
            </div>
          </div>
        ) : !viewerReady && hasKey ? (
          <div className="notice"><Icon name="shield" /><div><span className="skeleton">Checking that the address belongs to this fundraiser’s viewing key, in your browser</span></div></div>
        ) : check ? (
          <div className="notice notice-ok">
            <Icon name="shield" />
            <div><strong>Address checked in your browser.</strong> It belongs to this fundraiser’s public viewing key, fingerprint <span className="mono">{check}</span>.</div>
          </div>
        ) : (
          <div className="notice notice-caution">
            <Icon name="alert" />
            <div><strong>This fundraiser is not verified.</strong> Your donation will reach the address below, but it will not appear on this page.</div>
          </div>
        )}

        <label className="field">
          <span className="field-label">Message <small>optional</small></span>
          <input className="input" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Good luck!" aria-invalid={messageTooLong} />
          <span className="field-hint donate-counter" data-tone={messageTooLong ? 'error' : undefined}>
            <span>{messageTooLong ? 'That is too long for a payment note.' : hasKey ? 'Shown on the page without your name. Don’t write anything that identifies you.' : 'Sent to the organizer. It becomes public if they publish a viewing key later, so don’t write anything that identifies you.'}</span>
            <span className="num">{messageBytes} / {MESSAGE_BYTES}</span>
          </span>
        </label>

        <div className="donate-actions">
          <a className="btn btn-lg" href={ready ? link : undefined} aria-disabled={!ready} onClick={(event) => { if (!ready) event.preventDefault(); }}>
            <Icon name="wallet" size={20} />
            <span>{!checked ? 'Checking for changes' : amountError || (choice === 'other' && !other.trim()) ? 'Enter an amount' : `Open in my wallet${credits && credits > 0n ? ` · ${formatDash(credits)} DASH` : ''}`}</span>
          </a>
          <CopyButton value={checked ? campaign.address : ''} className="btn btn-secondary btn-lg" copied="Address copied">Copy address</CopyButton>
        </div>

        <div className="donate-qr">
          <button type="button" className="donate-qr-toggle" aria-expanded={checked && showQr} disabled={!checked} onClick={() => setShowQr((value) => !value)}>
            <span><Icon name="qr" size={18} />Paying from another device? Show the code</span>
            <Icon name="chevronDown" size={18} />
          </button>
          {checked && showQr ? (
            <div className="donate-qr-body">
              <div className="qr" role="img" aria-label="Payment code" dangerouslySetInnerHTML={{ __html: qr }} />
              <p className="address-full">{campaign.address}</p>
            </div>
          ) : null}
        </div>

        <ul className="donate-notes">
          <li><Icon name="eyeOff" size={18} />Pay from your shielded balance. A payment made straight from a public balance can be traced to it.</li>
          {hasKey ? <li><Icon name="clock" size={18} />Your donation shows up here about a minute after you send it.</li> : null}
          <li><Icon name="info" size={18} />Payments cannot be reversed, and nothing is deducted along the way.</li>
        </ul>
      </div>
    </Dialog>
  );
}
