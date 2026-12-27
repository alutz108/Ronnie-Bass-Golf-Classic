# Score alerts sender

Sends the lock-screen alerts for the Ronnie Bass Classic app: a nine or a match decided, and the team that wins the cup.

A web page cannot send alerts to other phones by itself, so this small program does it. It runs on Cloudflare's free plan.
It only reads the scores everyone can already see. It holds no event codes and cannot change anything in the event.

## Set it up once (about 5 minutes)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alutz108/Ronnie-Bass-Golf-Classic/tree/main/alerts-worker)

1. Tap the button above. Sign up for a free Cloudflare account, or sign in.
2. Connect your GitHub account when it asks. It makes its own copy of this folder there.
3. Leave every setting as it is and choose **Create and deploy**.
4. When it finishes, open the address it shows. It ends in `.workers.dev`. The page should say "Ronnie Bass Classic alerts are running."
5. That address goes into `index.html` as `PUSH_URL`.

## Each player, once

1. iPhone: add the app to the Home Screen and open it from there (iOS 16.4 or newer). Android: any recent Chrome works.
2. More > Score alerts > **Turn on lock-screen alerts**, then Allow.
3. Tap **Send me a test**.

## How it works

- When a phone saves a match result it calls `/look`. The sender reads the match records, compares them with last time, and sends one alert for whatever is new.
- It keeps checking once a minute for 20 minutes after the last news, in case a call was lost on a weak signal.
- Limits: 45 phones, one look every 4 seconds, 1,000 looks a day (about 14 database reads each).
- Opening the address in a browser shows how many phones have alerts on and when it last read the scores.
