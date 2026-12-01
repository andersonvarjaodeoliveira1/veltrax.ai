import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HOSTED_APP_URL, OPERATOR_NAME, getSiteUrl } from "@/lib/site";

import { PrivacyPortuguese } from "./portuguese";

const LAST_UPDATED = "November 19, 2026";
const CONTACT_EMAIL = "contato@gringatools.com";

export const metadata: Metadata = {
  // Texto legal: pode ser lido e indexado (o resto do site pede para não indexar).
  robots: { index: true, follow: true },
  other: { robots: "index, follow" },
  title: "Privacy Policy | ClipGringa",
  description:
    "How ClipGringa collects, uses, shares, and protects your data when you use the ClipGringa video-clipping service.",
  alternates: {
    canonical: `${getSiteUrl()}/privacy`,
  },
  openGraph: {
    title: "ClipGringa Privacy Policy",
    description: "How ClipGringa handles your data.",
    type: "website",
    url: `${getSiteUrl()}/privacy`,
    siteName: "ClipGringa",
  },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2
        className="text-2xl font-bold tracking-tight"
        style={{ fontFamily: "var(--font-syne), var(--font-geist-sans), system-ui" }}
      >
        {title}
      </h2>
      <div className="space-y-3 text-base leading-7 text-muted-foreground">{children}</div>
    </section>
  );
}

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b bg-background/95">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/logo.png" alt="ClipGringa" width={24} height={24} className="rounded-lg" />
            <span
              className="text-lg font-bold tracking-tight"
              style={{ fontFamily: "var(--font-syne), var(--font-geist-sans), system-ui" }}
            >
              ClipGringa
            </span>
          </Link>
          <a href={HOSTED_APP_URL} target="_blank" rel="noopener noreferrer">
            <Button variant="ghost" size="sm" className="hidden sm:inline-flex">
              Hosted App
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </a>
        </div>
      </header>

      <article className="mx-auto max-w-3xl px-6 py-14 md:py-20">
        {/* Português primeiro, para os membros; o texto em inglês (o mesmo conteúdo) vem logo abaixo. */}
        <div data-no-translate lang="pt-BR">
          <div className="space-y-3">
            <h1
              className="text-4xl font-extrabold tracking-tight sm:text-5xl"
              style={{ fontFamily: "var(--font-syne), var(--font-geist-sans), system-ui" }}
            >
              Política de Privacidade
            </h1>
            <p className="text-sm text-muted-foreground">Última atualização: 19 de novembro de 2026</p>
            <p className="text-sm text-muted-foreground">
              <a className="underline hover:text-foreground" href="#english">English version below.</a>
            </p>
          </div>
          <PrivacyPortuguese contactEmail={CONTACT_EMAIL} />
        </div>

        <div id="english" data-no-translate lang="en" className="mt-16 scroll-mt-6 border-t pt-12">
        <div className="space-y-3">
          <h2
            className="text-4xl font-extrabold tracking-tight sm:text-5xl"
            style={{ fontFamily: "var(--font-syne), var(--font-geist-sans), system-ui" }}
          >
            Privacy Policy
          </h2>
          <p className="text-sm text-muted-foreground">Last updated: {LAST_UPDATED}</p>
        </div>

        <div className="mt-12 space-y-10">
          <Section title="Overview">
            <p>
              This Privacy Policy explains how ClipGringa (&ldquo;ClipGringa,&rdquo; &ldquo;we,&rdquo;
              &ldquo;us&rdquo;) collects, uses, shares, and protects information when you use the
              ClipGringa apps and hosted service (the &ldquo;Service&rdquo;), which turn long-form
              videos into short, captioned clips. The Service is operated by {OPERATOR_NAME}.
            </p>
            <p>
              ClipGringa is also available as open-source software you can self-host. If you use a
              self-hosted instance operated by you or a third party, that operator&mdash;not
              ClipGringa&mdash;is responsible for the data processed by that instance. This policy
              describes the ClipGringa-operated hosted service.
            </p>
          </Section>

          <Section title="Information We Collect">
            <p className="font-medium text-foreground">Account information.</p>
            <p>
              When you create an account we collect your name, email address, CPF (Brazilian taxpayer
              number), phone number, and a securely hashed password. The CPF and phone number are used
              to confirm who is requesting access, release the account, and contact you for support.
              Authentication is handled by our auth provider; we do not store plaintext passwords.
            </p>
            <p className="font-medium text-foreground">Content you provide.</p>
            <p>
              To generate clips, we process the video URLs you submit (for example links to videos
              you are authorized to use) and any video files you upload. We store the resulting
              clips, transcripts, captions, and related processing metadata so you can view, edit,
              and export them. You are responsible for having the rights to any content you submit.
            </p>
            <p className="font-medium text-foreground">Billing information.</p>
            <p>
              Paid plans are processed by our payment processor, Stripe. We do not store your full
              card number; we retain your subscription status and a customer identifier needed to
              manage billing.
            </p>
            <p className="font-medium text-foreground">Usage, device, and log data.</p>
            <p>
              We collect session identifiers, IP address, and basic technical logs to operate,
              secure, and debug the Service. If analytics are enabled for the hosted site, we use a
              privacy-friendly analytics provider that does not build cross-site advertising
              profiles.
            </p>
            <p className="font-medium text-foreground">Campaign and referral information.</p>
            <p>
              When you visit our website while signed out, your browser keeps a record of how you
              first arrived, for up to 90 days. It stores this in your browser&apos;s local storage,
              not in a cookie. The record includes campaign tags in the link you followed (such as{" "}
              <code>utm_source</code>, <code>utm_campaign</code>, or a <code>ref</code> code), the
              domain of the referring website (not the full address), the page you landed on, and
              the time of that visit. Page addresses are reduced to their route, so share links and
              project IDs are never recorded. Nothing is recorded while you are signed in.
            </p>
            <p>
              The first account to sign in on that browser claims the record, and it is then deleted
              from the browser so no other account can use it. If that account is new, we save the
              record to it once, shortly after sign-up. We also note when you first download or export a clip. We use this to learn
              which channels bring people who find ClipGringa useful. If analytics are enabled, the
              sign-up and clip-export events we send to our analytics provider include the same
              campaign fields. We don&apos;t use this information for advertising or sell it. You can
              remove the record from your browser by clearing site data for clipgringa.gringatools.com.
            </p>
          </Section>

          <Section title="How We Use Your Information">
            <ul className="list-disc space-y-2 pl-6">
              <li>Provide the Service&mdash;process your videos and generate, edit, and export clips.</li>
              <li>Authenticate you and keep your account secure.</li>
              <li>Process payments and manage subscriptions.</li>
              <li>Send transactional email (for example sign-up confirmation, completion notices, and billing receipts).</li>
              <li>Maintain, debug, secure, and improve the Service.</li>
              <li>Understand which campaigns and referring sites lead to sign-ups and first clip exports.</li>
              <li>Comply with legal obligations and enforce our terms.</li>
            </ul>
          </Section>

          <Section title="Service Providers &amp; Subprocessors">
            <p>
              We share data with vendors that process it on our behalf, only as needed to provide
              the Service:
            </p>
            <ul className="list-disc space-y-2 pl-6">
              <li><span className="text-foreground">Transcription</span> &mdash; to transcribe audio from your videos.</li>
              <li><span className="text-foreground">AI/LLM providers</span> &mdash; to analyze transcripts and identify clip-worthy segments.</li>
              <li><span className="text-foreground">Stripe</span> &mdash; payment processing.</li>
              <li><span className="text-foreground">Email delivery</span> &mdash; transactional emails.</li>
              <li><span className="text-foreground">Hosting &amp; infrastructure</span> &mdash; to run the Service.</li>
              <li><span className="text-foreground">Analytics</span> &mdash; when enabled, to measure site visits, sign-ups, and clip exports.</li>
            </ul>
            <p>
              We do not sell your personal information, and we do not use it for cross-context
              behavioral advertising. We may disclose information if required by law or to protect
              the rights, safety, and security of our users and the Service.
            </p>
          </Section>

          <Section title="ClipGringa Flow Browser Extension">
            <p>
              The optional &ldquo;ClipGringa &middot; Flow&rdquo; Chrome extension helps you run the
              prompts of a ClipGringa package inside your own Google Flow project. It only runs on{" "}
              <code>flow.google.com</code>, <code>labs.google</code> (Flow pages only) and on the
              ClipGringa site itself, where it answers whether your Flow account is connected.
            </p>
            <p>
              The extension does not sell personal data and makes no network requests of its own.
              While you are signed in to ClipGringa, it tells the site whether your Google account
              is signed in to Flow and, when Flow shows them on screen, your Flow plan name and
              credit balance. ClipGringa stores only those values and the time of the last check,
              so you and the ClipGringa administrator can see the connection status. The package you paste into it (prompts and file names)
              and its progress are kept only in your browser&apos;s local extension storage so a
              run can continue after a reload; you can remove them by deleting the extension. We
              do not receive your Google password or e-mail, your Flow projects, prompts or generated media.
            </p>
            <p>
              The &ldquo;debugger&rdquo; permission is used only to send a real mouse click to the
              Flow tab you are using (Flow ignores simulated clicks), and the &ldquo;downloads&rdquo;
              permission is used only to name the videos you download (for example
              Video01_Cena01.mp4). Neither is used to read other sites or tabs.
            </p>
          </Section>

          <Section title="YouTube Data">
            <p>
              The format radar uses YouTube API Services to find public short videos. For each
              video it stores only public information that YouTube returns: the title, the channel
              name, the thumbnail address, the publication date, the duration and the public view,
              like, comment and subscriber counts. It does not download videos, does not ask for
              access to your YouTube or Google account and collects no personal data about
              viewers. This information is refreshed daily and deleted within 30 days. By using the
              radar you agree to be bound by the{" "}
              <a className="text-foreground underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube Terms of Service</a>;
              the{" "}
              <a className="text-foreground underline" href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a>{" "}
              explains how Google handles data.
            </p>
          </Section>

          <Section title="Facebook Pages and Meta Data">
            <p>
              If you choose to connect a Facebook Page, you sign in with Facebook and Meta shares
              with us your Facebook user ID and name, the list of Pages you manage, and an access
              token for each Page you select. We use them only to do what you ask inside
              ClipGringa: publish and schedule your posts, read your own Pages&apos; posts, videos
              and their view counts so you can see which format is working, read the comments on
              your posts to send the link you configured to people who comment a keyword you chose,
              and, if you turn it on, answer messages sent to your Page.
            </p>
            <p>
              For those automatic replies we store the comment or message text, its ID, and the
              ID and name Facebook gives your Page for the person who wrote it, so nobody is
              answered twice. ClipSpy searches Meta&apos;s public Ad Library; it stores public ad
              information (the advertiser Page, the ad text and dates) and no personal data about
              the people who saw those ads.
            </p>
            <p>
              Access tokens are stored encrypted on our server and are never shown again in the
              app or sent to your browser. We do not sell data received from Meta, do not use it
              for advertising, and do not share it with anyone other than the service providers
              that host ClipGringa. You can remove a Facebook sign-in or a Page at any time in the
              Facebook area of the app, which deletes its token, comments, messages and statistics
              from our server. Step-by-step instructions are on the{" "}
              <Link className="text-foreground underline" href="/data-deletion">data deletion page</Link>.
            </p>
          </Section>

          <Section title="Data Retention">
            <p>
              We retain your account information, including any campaign and referral information
              saved at sign-up, for as long as your account is active. Your tasks,
              uploaded videos, and generated clips are retained until you delete them or delete your
              account. Temporary processing files are deleted automatically after processing. We may
              retain limited records as required for legal, security, or accounting purposes.
            </p>
          </Section>

          <Section title="Your Rights &amp; Choices">
            <p>
              You can access and update your account information in the app. You can delete
              individual tasks and clips at any time. You can delete your account&mdash;which removes
              your associated data&mdash;from the app, or by contacting us at{" "}
              <a className="text-foreground underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
            <p>
              Depending on where you live (for example under GDPR or CCPA/CPRA), you may have rights
              to access, correct, delete, or port your personal data, and to object to or restrict
              certain processing. To exercise these rights, contact us at the address below. We will
              not discriminate against you for exercising your rights.
            </p>
          </Section>

          <Section title="Security">
            <p>
              We use industry-standard safeguards, including encryption in transit (HTTPS). On
              mobile devices, session credentials are stored in the operating system keychain. No
              method of transmission or storage is completely secure, but we work to protect your
              information using reasonable technical and organizational measures.
            </p>
          </Section>

          <Section title="International Transfers">
            <p>
              We may process and store information in countries other than where you live. Where
              required, we use appropriate safeguards for such transfers.
            </p>
          </Section>

          <Section title="Children&rsquo;s Privacy">
            <p>
              The Service is not directed to children under 13 (or the minimum age required in your
              jurisdiction), and we do not knowingly collect personal information from them. If you
              believe a child has provided us personal information, contact us and we will delete it.
            </p>
          </Section>

          <Section title="Changes to This Policy">
            <p>
              We may update this Privacy Policy from time to time. When we do, we will revise the
              &ldquo;Last updated&rdquo; date above and, where appropriate, provide additional
              notice. Your continued use of the Service after an update means you accept the revised
              policy.
            </p>
          </Section>

          <Section title="Contact Us">
            <p>
              Questions about this policy or your data? Email us at{" "}
              <a className="text-foreground underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          </Section>
        </div>
        </div>

        <div className="mt-14 border-t pt-8 text-sm text-muted-foreground">
          <Link href="/" className="underline hover:text-foreground">
            Back to ClipGringa
          </Link>
        </div>
      </article>
    </main>
  );
}
