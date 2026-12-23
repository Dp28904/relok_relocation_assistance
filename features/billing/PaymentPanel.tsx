"use client";

import React, { useEffect, useState } from 'react';
import { Check, Copy, CreditCard, Smartphone } from 'lucide-react';
import { payOnline } from '@/lib/payments/checkout-client';
import { cancelListingPayment, startListingPayment, submitListingPayment } from '@/actions/billing.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { cleanUtr, formatRupees, isValidUtr, upiLink, type BillingConfig, type PlacePayment } from '@/lib/billing';

const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.';

/** A small "Copy" button that says "Copied" for a moment. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked: the text is selectable on screen */
        }
      }}
      className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2 py-1 text-xs font-medium text-body hover:bg-canvas cursor-pointer"
    >
      {done ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/**
 * Paying for a listing by UPI, with no payment gateway. Steps for the owner:
 *   1. pay the amount to our UPI ID (link or QR), putting the reference in the note;
 *   2. type the 12-digit UTR their UPI app shows;
 *   3. wait: an admin matches it in the bank and the listing goes live.
 * The panel only guides; the database decides what is live.
 */
export function PaymentPanel({
  propertyId,
  billing,
  payment: initial,
  onChanged,
  onPaid,
}: {
  propertyId: string;
  billing: BillingConfig;
  payment: PlacePayment | null;
  onChanged?: () => void;
  /** Paid online and live. The parent shows the message: its reload can replace this panel. */
  onPaid?: () => void;
}) {
  const [payment, setPayment] = useState<PlacePayment | null>(initial);
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const [online, setOnline] = useState<'idle' | 'paying' | 'confirming' | 'paid' | 'pending'>('idle');
  const [showUpi, setShowUpi] = useState(!billing.online);

  const open = payment && (payment.status === 'pending' || payment.status === 'submitted') ? payment : null;
  const link =
    open && billing.upi_id
      ? upiLink({ upiId: billing.upi_id, payeeName: billing.payee_name, amountPaise: open.amount_paise, reference: open.reference })
      : '';

  // The QR is made in the browser: nothing about the payment is sent to a third party.
  useEffect(() => {
    if (!link || open?.status !== 'pending') return;
    let cancelled = false;
    import('qrcode').then((m) => m.toDataURL(link, { margin: 1, width: 192 })).then((url) => !cancelled && setQr(url)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [link, open?.status]);

  const price = formatRupees(billing.price_paise);

  // Card, UPI app, netbanking or wallet through Razorpay. Goes live as soon as the gateway confirms (webhook).
  const payNow = async () => {
    setError('');
    setOnline('paying');
    const res = await payOnline('listing_30d', propertyId);
    if (res.status === 'paid') {
      setOnline('paid');
      onPaid?.();
      onChanged?.();
    } else if (res.status === 'pending') {
      setOnline('pending');
    } else {
      setOnline('idle');
      if (res.status === 'failed') setError(res.error);
    }
  };

  if (online === 'paid' || online === 'pending') {
    return (
      <div role="status" className="rounded-lg border border-line bg-white p-4 text-sm text-body">
        <p className="font-medium text-ink">{online === 'paid' ? 'Payment received. Your listing is live.' : 'Payment received. Confirming with the bank…'}</p>
        <p className="mt-1">
          {online === 'paid'
            ? `It stays live for ${billing.period_days} days. Your GST invoice is in the email we just sent.`
            : 'This usually takes a minute. Your listing goes live by itself and we will email you; no need to pay again.'}
        </p>
      </div>
    );
  }

  const onlineBlock = billing.online ? (
    <div className="space-y-2">
      <Button fullWidth={false} isLoading={online === 'paying'} icon={<CreditCard className="size-4" aria-hidden />} onClick={payNow}>
        Pay {formatRupees(open?.amount_paise ?? billing.price_paise)} online
      </Button>
      <p className="text-xs text-muted">UPI, card, netbanking or wallet. The listing goes live as soon as the payment is confirmed.</p>
      {!showUpi && (
        <button type="button" onClick={() => setShowUpi(true)} className="text-xs text-muted underline hover:text-ink cursor-pointer">
          Or pay to our UPI ID and send the reference
        </button>
      )}
    </div>
  ) : null;

  if (!billing.upi_id && !billing.online) {
    return (
      <div className="rounded-lg border border-line bg-white p-4 text-sm text-body">
        Payments are being set up. Please check back soon, or write to us from the Help page.
      </div>
    );
  }

  const start = async () => {
    setBusy(true);
    setError('');
    const res = await startListingPayment({ propertyId }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    setBusy(false);
    if (!res.success) return setError(res.error);
    setPayment({ id: res.data.id, reference: res.data.reference, status: res.data.status, amount_paise: res.data.amount_paise, utr: res.data.utr, note: null });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!open) return;
    setBusy(true);
    setError('');
    const res = await submitListingPayment({ paymentId: open.id, utr }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    setBusy(false);
    if (!res.success) return setError(res.error);
    setPayment({ ...open, status: 'submitted', utr: cleanUtr(utr) });
    onChanged?.();
  };

  const cancel = async () => {
    if (!open) return;
    setBusy(true);
    const res = await cancelListingPayment({ paymentId: open.id }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    setBusy(false);
    if (res.success) {
      setPayment(null);
      setUtr('');
      onChanged?.();
    } else setError(res.error);
  };

  // ------------------------------------------------------------------ waiting for us
  if (open?.status === 'submitted') {
    return (
      <div role="status" className="rounded-lg border border-line bg-white p-4 text-sm text-body">
        <p className="font-medium text-ink">We have your payment details. Thank you.</p>
        <p className="mt-1">
          We are matching reference <span className="font-mono">••••{open.utr?.slice(-4)}</span> in our bank account. Your listing goes live as soon as it matches,
          usually within a day, and we will email you.
        </p>
        <p className="mt-2 text-xs text-muted">Payment reference {open.reference}</p>
      </div>
    );
  }

  // ------------------------------------------------------------------ nothing started, or the last one was refused
  if (!open) {
    return (
      <div className="space-y-3 rounded-lg border border-line bg-white p-4 text-sm">
        {payment?.status === 'rejected' && (
          <FormAlert>
            We could not match your last payment{payment.note ? `: ${payment.note}` : '.'} If you paid, start again and send the UTR once more.
          </FormAlert>
        )}
        {error && <FormAlert>{error}</FormAlert>}
        <p className="text-body">
          Pay {price} to put this listing live for {billing.period_days} days.
          {!billing.online && ' You pay by UPI to us directly: no card or account needed.'}
        </p>
        {onlineBlock}
        {showUpi && billing.upi_id && (
          <Button fullWidth={false} variant={billing.online ? 'secondary' : 'primary'} isLoading={busy} onClick={start}>
            {billing.online ? 'Pay by UPI ID instead' : `Pay ${price}`}
          </Button>
        )}
      </div>
    );
  }

  // ------------------------------------------------------------------ pay, then send the UTR
  // (An online attempt also leaves an open payment row. Without a UPI ID, only the online button applies.)
  if (!billing.upi_id) {
    return (
      <div className="space-y-3 rounded-lg border border-line bg-white p-4 text-sm">
        {error && <FormAlert>{error}</FormAlert>}
        {onlineBlock}
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-lg border border-line bg-white p-4 text-sm">
      {billing.online && (
        <div className="border-b border-line pb-4">
          {onlineBlock}
          <p className="mt-3 text-xs font-medium text-muted">Or pay by UPI ID:</p>
          {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
        </div>
      )}
      <ol className="list-decimal space-y-4 pl-5 text-body">
        <li>
          <p className="font-medium text-ink">Pay {formatRupees(open.amount_paise)} by UPI</p>
          <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start">
            {qr && (
              <img src={qr} alt={`UPI QR code for ${formatRupees(open.amount_paise)}`} className="size-40 rounded-lg border border-line bg-white p-1" />
            )}
            <div className="space-y-2">
              <a
                href={link}
                className="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white hover:opacity-90 sm:hidden"
              >
                <Smartphone className="size-4" aria-hidden /> Open my UPI app
              </a>
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-muted">UPI ID</span> <span className="select-all font-mono text-ink">{billing.upi_id}</span>
                <CopyButton text={billing.upi_id ?? ''} label="UPI ID" />
              </p>
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-muted">Write this in the note</span> <span className="select-all font-mono text-ink">{open.reference}</span>
                <CopyButton text={open.reference} label="reference" />
              </p>
              <p className="text-xs text-muted">Paying to {billing.payee_name}. Scan the code with any UPI app, or pay to the UPI ID.</p>
            </div>
          </div>
        </li>
        <li>
          <form onSubmit={submit} className="space-y-2" noValidate>
            <label className="block font-medium text-ink" htmlFor={`utr-${open.id}`}>
              Enter the 12-digit UTR
            </label>
            <p className="text-xs text-muted">Your UPI app shows it after paying, as &ldquo;UTR&rdquo;, &ldquo;UPI reference&rdquo; or &ldquo;transaction ID&rdquo;.</p>
            {error && <FormAlert>{error}</FormAlert>}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id={`utr-${open.id}`}
                value={utr}
                onChange={(e) => setUtr(e.target.value.replace(/[^\d\s]/g, '').slice(0, 16))}
                inputMode="numeric"
                autoComplete="off"
                placeholder="123456789012"
                className={`${inputClasses} font-mono sm:max-w-56`}
              />
              <Button type="submit" fullWidth={false} isLoading={busy} disabled={!isValidUtr(utr)}>
                I have paid
              </Button>
            </div>
          </form>
        </li>
      </ol>
      <button type="button" onClick={cancel} disabled={busy} className="text-xs text-muted underline hover:text-ink cursor-pointer">
        Cancel this payment
      </button>
    </div>
  );
}
