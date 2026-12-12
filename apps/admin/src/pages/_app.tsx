import '../styles/globals.css';

import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import type {AppProps} from 'next/app';
import Head from 'next/head';
import {Toaster} from 'sonner';

import {AuthGate} from '../components/AuthGate';
import {Layout} from '../components/Layout';

dayjs.extend(relativeTime);

export default function App({Component, pageProps}: AppProps) {
  return (
    <>
      <Head>
        <title>Emailmile admin</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <AuthGate>
        {me => (
          <Layout email={me.email}>
            <Component {...pageProps} />
          </Layout>
        )}
      </AuthGate>
      <Toaster richColors position="top-right" />
    </>
  );
}
