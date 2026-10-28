This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Test QR camera login over HTTPS on a phone

`localhost` on the phone points to the phone itself. For LAN testing, use the laptop's IPv4 address and a certificate that includes that IP and is trusted by the phone. Next's default `--experimental-https` certificate is for localhost, so it is not enough for this setup.

1. Find the laptop's Wi-Fi IPv4 address with `ipconfig` (for example, `192.168.1.25`). Install [mkcert](https://github.com/FiloSottile/mkcert) on the laptop.
2. In an elevated PowerShell terminal, install mkcert's local CA once, then generate a certificate for the laptop's exact IPv4 address:

```powershell
mkcert -install
New-Item -ItemType Directory -Force certificates
mkcert -cert-file ./certificates/lan.pem -key-file ./certificates/lan-key.pem 192.168.1.25
```

Replace `192.168.1.25` with your laptop's address in both the certificate command and the phone URL. Start Next with the generated certificate:

```bash
next dev --hostname 0.0.0.0 --experimental-https --experimental-https-key ./certificates/lan-key.pem --experimental-https-cert ./certificates/lan.pem
```

3. To avoid the certificate warning blocking camera access, install mkcert's public root CA on the Android phone. Run `mkcert -CAROOT` on the laptop, copy the `rootCA.pem` file from that folder to the phone, then install it in Android's Security settings as a CA certificate. The exact menu name varies by Android version; look under **Security & privacy → More security settings → Encryption & credentials → Install a certificate → CA certificate**. Do not copy or share `rootCA-key.pem`.
4. On the phone, open `https://192.168.1.25:3000`, sign in, and visit `/scan`. Tap **Start camera** and allow camera access. Keep using the same IP and HTTPS scheme so the QR origin matches.

For localhost-only testing on the laptop, `next dev --experimental-https` is sufficient.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
