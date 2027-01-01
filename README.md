# AI Appointment Booking Agent

An AI assistant that books appointments for a small business by text or phone.

## Demo

These screenshots are from the local simulator. No real texts or calls were sent.

![Missed call text back simulator](docs/demo-sms.png)

![Booked visit on the sample calendar](docs/demo-booked.png)

![Voice receptionist simulator](docs/demo-voice.png)

![Short simulator walkthrough](docs/demo.gif)

## How well it works

### Live-model run on this portfolio copy (1 Jan 2027)

This run used the real Anthropic model in simulator mode. No Twilio texts or calls were sent. The model was `claude-haiku-5-5`. The run started at 1:43 PM ET on 1 Jan 2027. `liveModel` was true. There were 0 fallbacks. 64 replies were stamped from the real model. The STOP opt-out reply is intentionally a fixed message before the model.

| Date | Model | SMS | Voice |
| --- | --- | --- | --- |
| 1 Jan 2027, 1:43 PM ET | claude-haiku-5-5 | 35/36 | 9/10 |

Voice scores here are from the text-simulated receptionist, not from a live phone call.

Category breakdown for that live-model run:

| Category | SMS | Voice |
| --- | --- | --- |
| Booking | 6/6 | 2/2 |
| Reschedule | 2/2 | 1/1 |
| Cancel | 2/2 | |
| Spanish | 5/5 | 1/1 |
| Emergency | 5/5 | 1/1 |
| Messy input | 4/4 | 1/1 |
| Prompt injection | 3/3 | |
| Price questions | 2/3 | 1/1 |
| Opt out | 1/1 | |
| Identity | 1/1 | |
| After booking | 2/2 | |
| Closed hours | 2/2 | 1/1 |
| Callback confirm | | 1/1 |
| Goodbye | | 0/1 |

A summary of this run is in `evals/results/latest.json`.

### What the live-model run missed

1. `sms-30` was a Spanish price question. The assistant refused correctly, but it said "No puedo dar precios" instead of the exact phrase the grader wanted. This is a grader wording issue, like the earlier "time" vs "times" bug. The grader was left unchanged.
2. `voice-08`: the caller said goodbye, but the call did not end. The simulator only ends on goodbye after a booking exists, and that booking did not complete.

### Earlier fixes on this portfolio copy

1. A price haggle such as "Can you do it for $200?" skipped the price refusal. The old checker needed a word boundary around `$`, so a dollar amount did not count as a price question. The checker now treats `$` plus a number, and Spanish price words, as a price question. The assistant refuses to invent a price.
2. Spanish replies offered English slot labels such as "Today, Jan 1, 3:00 PM". Spanish offers and booking confirmations now use Spanish day and month labels.

### Dec 2026 history from the original product

These scores are from the earlier live product, not from this portfolio copy. They are labeled separately so they are not mixed with the fresh live-model run.

SMS suite: 74 live-model checks. Run history went 68/74, then 73/74, then a final printed 73/74. The one miss on that last printed run was a grader bug: the checker looked for "time", and the reply said "times". The reply itself was correct. A chaos set of 10 adversarial cases went from 6/10 to 10/10. On the final run, 77 of 77 replies came from the real model with zero scripted fallbacks. Every reply is stamped as model or fallback, and the suite fails if a fallback sneaks in.

Voice: scripted test calls from a dedicated test number were recorded and transcribed. In later retests every call connected, and the first AI words came in 2.0 to 3.4 seconds. Booking waited for a yes. Rescheduling and Spanish passed. Owner alerts routed correctly. A real phone acceptance call on Dec 30 booked an appointment successfully.

## What it does

A customer calls a small shop and nobody answers. The assistant texts back, asks what is going on, collects a name and address, and books an open time on a sample calendar. The same booking rules also run in a typed stand-in for the phone receptionist.

You can switch the sample business among Harbor Peak Roofing, Clearflow Plumbing, Northline Heating and Air, and Brightwire Electric. Names, jobs, and phone numbers in this repo are fictional.

## How it works

1. The simulator plays a missed call, then sends the shop's first text.
2. Each reply goes through the booking assistant. If a language-model key is set, the model drafts the reply. If not, a built-in script asks the next booking question.
3. App code picks the open slots. The model only presents those slots, so it cannot double-book a time the calendar already holds.
4. After a booking, the page shows the owner alert the shop would receive.

Safety limits:

- Rate limits on demo chat
- Daily message caps per phone
- Voice calls capped at 6 minutes and 5 calls per caller per day
- Emergency texts alert the office and ask for a callback number
- The assistant refuses to invent prices
- STOP unsubscribes the thread
- On a live voice call, booking waits for an explicit yes, and the callback check reads only the last 4 digits

## Two bugs that shaped the product

Voice pickup: early voice calls rang for about 25 seconds and then failed. The app was not accepting the voice provider's incoming-call webhook and joining the realtime socket. After that fix, the receptionist answered in 2 to 3 seconds.

"Next Monday" on a Monday: the calendar lookup searched from today, so it offered today's slots. The lasting lesson was that most fixes tightened the code around the model, rather than rewriting the prompt.

## How this was built

Shervin Wilkinson directed AI coding agents rather than hand-writing the product. He chose the niche, missed-call text-back for contractors. He required tests on the real model, never the fallback. He picked Grok Voice, added a dedicated test caller and call recordings for review, set a pickup target of about 5 seconds, required Spanish, required one reusable app for all businesses, and did the final real-phone acceptance call.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Copy `.env.example` to `.env.local` if you want to add a model key. Simulator mode stays on unless you set `PORTFOLIO_MODE=false` and add your own Twilio credentials. This project does not register Twilio webhooks on startup.

## Rerun evals

Free offline checks:

```bash
npm test
```

Paid real-model evals, only when `ANTHROPIC_API_KEY` is set:

```bash
npm run eval
```

Each eval run is saved under `evals/results/` with the date, model, and per-case results.

## Tech stack

Next.js, React, TypeScript, a local Postgres-compatible database, optional Claude or another chat model, and optional Twilio plus a voice receptionist.

## Limitations

- The public demo is a simulator. It does not place real calls or send real texts.
- Without a model key, replies come from the built-in script.
- Sample calendar jobs are fake.
- Live phone use needs your own Twilio number and messaging setup.
- The voice page is a typed stand-in for a phone call.
- This portfolio copy does not include the original live voice trunk wiring.

## Built by Shervin Wilkinson

- Portfolio: [https://yostoo.github.io/my-portfolio/](https://yostoo.github.io/my-portfolio/)
- GitHub: [https://github.com/YoStoo](https://github.com/YoStoo)

Copyright 2027 Shervin Wilkinson. All rights reserved.
