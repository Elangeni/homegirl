"use client";

import { useState } from "react";
import { BILLING, localToday } from "@/lib/bookshelf/model";
import { addMonths } from "@/lib/bookshelf/subscriptions";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/TextField";
import { saveRecord } from "../actions";
import { Check, FormError, Select, num } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { Sheet } from "../_ui/Sheet";
import { useAct } from "../_ui/useAct";

export function NewSubscription() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Add a subscription</Button>
      {open ? <SubscriptionForm onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SubscriptionForm({ onClose }: { onClose: () => void }) {
  // Ids are made once, so a second press of Save finishes the same subscription.
  const [ids] = useState(() => ({ sub: crypto.randomUUID(), price: crypto.randomUUID(), promo: crypto.randomUUID() }));
  const [v, setV] = useState({ name: "", started: localToday(), billing: "1", currency: "USD", price: "", promo: false, promoPrice: "", promoMonths: "3", once: false });
  const set = (part: Partial<typeof v>) => setV((now) => ({ ...now, ...part }));
  const { busy, error, run, setError } = useAct();

  const save = () => {
    const [price, promoPrice, months] = [num(v.price), num(v.promoPrice), num(v.promoMonths)];
    if (v.price.trim() && price === null) return setError("The regular price isn’t a number.");
    if (v.promo && (promoPrice === null || !months || !Number.isInteger(months) || months > 36)) return setError("Enter the promotional price and how many whole months it lasts.");
    run(async () => {
      const sub = await saveRecord("subscription", ids.sub, { name: v.name, started_on: v.started || null, billing_months: Number(v.billing), currency: v.currency });
      if (!sub.ok) return sub;
      if (v.promo) {
        const promo = await saveRecord("price", ids.promo, { subscription_id: ids.sub, starts_on: v.started, amount: promoPrice, promotional: true, covers_months: v.once ? months : null });
        if (!promo.ok) return promo;
      }
      if (price !== null) return saveRecord("price", ids.price, { subscription_id: ids.sub, starts_on: v.promo ? addMonths(v.started, months!) : v.started, amount: price });
      return sub;
    }, onClose);
  };

  return (
    <Sheet title="Add a subscription" onClose={onClose}>
      <form
        className={forms.form}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TextField label="Name" placeholder="Kindle Unlimited" value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <div className={forms.pair}>
          <TextField label="Started on" type="date" value={v.started} onChange={(e) => set({ started: e.target.value })} />
          <Select label="Charged" options={BILLING} value={v.billing} onChange={(billing) => set({ billing })} />
        </div>
        <div className={forms.pair}>
          <TextField label="Regular price per charge" inputMode="decimal" placeholder="11.99" value={v.price} onChange={(e) => set({ price: e.target.value })} />
          <TextField label="Currency" maxLength={3} value={v.currency} onChange={(e) => set({ currency: e.target.value })} />
        </div>
        <Check label="It started with a promotion" checked={v.promo} onChange={(promo) => set({ promo })} />
        {v.promo ? (
          <>
            <div className={forms.pair}>
              <TextField label="Promotional price" inputMode="decimal" placeholder="0.99" value={v.promoPrice} onChange={(e) => set({ promoPrice: e.target.value })} />
              <TextField label="For how many months" inputMode="numeric" value={v.promoMonths} onChange={(e) => set({ promoMonths: e.target.value })} />
            </div>
            <Check label="That was one charge for the whole promotion" hint="Otherwise it’s counted at every billing date." checked={v.once} onChange={(once) => set({ once })} />
          </>
        ) : null}
        <FormError>{error}</FormError>
        <div className={forms.actions}>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
