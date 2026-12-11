import {Button, Tabs, TabsContent, TabsList, TabsTrigger} from '@plunk/ui';
import {useState} from 'react';
import {toast} from 'sonner';
import {mutate as globalMutate} from 'swr';

import {ChannelsTab} from '../components/alerts/Channels';
import {EventsList} from '../components/alerts/Events';
import {RulesTab} from '../components/alerts/Rules';
import {PageHeader} from '../components/ui';
import {api} from '../lib/api';

export default function AlertsPage() {
  const [running, setRunning] = useState(false);
  const run = async () => {
    setRunning(true);
    try {
      await api.post('/admin/alerts/evaluate');
      toast.success('Evaluation finished');
      await globalMutate(() => true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRunning(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Alerts"
        description="Rules watch delivery per customer, domain, IP, pool and mailbox provider. Firing alerts also appear on the Overview."
        actions={
          <Button variant="outline" size="sm" disabled={running} onClick={() => void run()}>
            {running ? 'Evaluating…' : 'Run evaluation now'}
          </Button>
        }
      />
      <Tabs defaultValue="events">
        <TabsList>
          <TabsTrigger value="events">Events</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
          <TabsTrigger value="channels">Channels</TabsTrigger>
        </TabsList>
        <TabsContent value="events" className="mt-4">
          <EventsList />
        </TabsContent>
        <TabsContent value="rules" className="mt-4">
          <RulesTab />
        </TabsContent>
        <TabsContent value="channels" className="mt-4">
          <ChannelsTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
