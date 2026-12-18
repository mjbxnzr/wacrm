'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { toast } from 'sonner';
import { MessageTemplate } from '@/types';
import { Step1ChooseTemplate } from '@/components/broadcasts/step1-choose-template';
import { Step2SelectAudience } from '@/components/broadcasts/step2-select-audience';
import { Step3Personalize } from '@/components/broadcasts/step3-personalize';
import { Step4ScheduleSend } from '@/components/broadcasts/step4-schedule-send';
import { broadcastPartName } from '@/lib/broadcast-sequence';
import {
  useBroadcastSending,
  type BroadcastMessage,
} from '@/hooks/use-broadcast-sending';
import type { AudienceConfig } from '@/lib/broadcast-audience';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';

const steps = [
  { label: 'template', key: 'template' },
  { label: 'audience', key: 'audience' },
  { label: 'personalize', key: 'personalize' },
  { label: 'send', key: 'send' },
] as const;

export default function NewBroadcastPage() {
  const router = useRouter();
  const t = useTranslations('Broadcasts.new');
  const { accountId } = useAuth();
  const { createAndSendBroadcast, isProcessing, progress } =
    useBroadcastSending();

  const [currentStep, setCurrentStep] = useState(0);
  const [messages, setMessages] = useState<BroadcastMessage[]>([]);
  const [editing, setEditing] = useState(0);
  const [audience, setAudience] = useState<AudienceConfig>({ type: 'all' });
  const [name, setName] = useState('');
  const current = messages[editing];

  function toggleTemplate(template: MessageTemplate) {
    setMessages((previous) => {
      if (previous.some((m) => m.template.id === template.id)) {
        return previous.filter((m) => m.template.id !== template.id);
      }
      if (previous.length >= 2) return previous;
      return [...previous, { template, variables: {}, headerMediaUrl: '' }];
    });
    setEditing(0);
  }

  function updateMessage(patch: Partial<BroadcastMessage>) {
    setMessages((previous) =>
      previous.map((message, i) =>
        i === editing ? { ...message, ...patch } : message
      )
    );
  }

  async function handleSend() {
    if (!messages.length || !name.trim() || isProcessing) return;
    try {
      const { broadcastId, interruption, secondSkipped, secondError } =
        await createAndSendBroadcast({ name, messages, audience });
      if (secondSkipped) toast.warning(t('secondSkipped'));
      if (secondError !== undefined)
        toast.error(t('secondError', { error: secondError }));
      if (interruption === 'lease_lost') toast.warning(t('toastSendTakenOver'));
      if (interruption === 'lease_error')
        toast.error(t('toastSendInterrupted'));
      router.push(
        messages.length === 2 && !interruption
          ? '/broadcasts'
          : `/broadcasts/${broadcastId}`
      );
    } catch (err) {
      // Previously swallowed with console.error — the wizard would
      // just no-op, leaving the user confused. Surface the reason.
      const message = err instanceof Error ? err.message : t('broadcastFailed');
      console.error('Broadcast failed:', err);
      toast.error(message);
    }
  }

  /**
   * Writes a draft broadcast row — no recipients, no sending. The user
   * can revisit it via the list page to finish the flow later. We
   * don't persist the in-progress audience/variable config here
   * because the current schema doesn't carry it past `audience_filter`
   * and `template_variables`; those are enough for the user to
   * recognize the draft but not to exactly round-trip into the wizard.
   * A full resume-draft UX is a future polish.
   */
  async function handleSaveDraft() {
    if (!messages.length || !name.trim()) {
      toast.error(t('toastGiveName'));
      return;
    }
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      toast.error(t('toastNotSignedIn'));
      return;
    }
    if (!accountId) {
      toast.error(t('toastNotLinked'));
      return;
    }

    const drafts = messages.map(({ template, variables }, index) => ({
      user_id: user.id,
      account_id: accountId,
      name: broadcastPartName(name, index, messages.length),
      template_name: template.name,
      template_language: template.language ?? 'en_US',
      template_variables: variables,
      audience_filter: {
        type: audience.type,
        tagIds: audience.tagIds,
        customField: audience.customField,
        excludeTagIds: audience.excludeTagIds,
        countryCode: audience.countryCode,
        leadStatuses: audience.leadStatuses,
      },
      status: 'draft',
      total_recipients: 0,
      sent_count: 0,
      delivered_count: 0,
      read_count: 0,
      replied_count: 0,
      failed_count: 0,
    }));
    const { error } = await supabase.from('broadcasts').insert(drafts);

    if (error) {
      toast.error(t('toastFailedDraft', { error: error.message }));
      return;
    }
    toast.success(t('toastDraftSaved'));
    router.push('/broadcasts');
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-foreground text-2xl font-bold">{t('title')}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t('subtitle')}</p>
      </div>

      {/* Step Indicator */}
      <div className="flex items-center justify-between">
        {steps.map((step, index) => {
          const isActive = index === currentStep;
          const isCompleted = index < currentStep;

          return (
            <div key={step.key} className="flex flex-1 items-center">
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition-all ${
                    isCompleted
                      ? 'bg-primary text-primary-foreground'
                      : isActive
                        ? 'border-primary bg-primary/10 text-primary border-2'
                        : 'border-border bg-muted text-muted-foreground border'
                  }`}
                >
                  {isCompleted ? <Check className="h-4 w-4" /> : index + 1}
                </div>
                <span
                  className={`hidden text-sm font-medium sm:block ${
                    isActive
                      ? 'text-foreground'
                      : isCompleted
                        ? 'text-primary'
                        : 'text-muted-foreground'
                  }`}
                >
                  {t(`steps.${step.label}`)}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div
                  className={`mx-3 h-px flex-1 ${
                    index < currentStep ? 'bg-primary' : 'bg-muted'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Step Content */}
      <div className="relative min-h-[400px]">
        <div
          className="transition-all duration-300 ease-in-out"
          style={{
            opacity: isProcessing ? 0.6 : 1,
            pointerEvents: isProcessing ? 'none' : 'auto',
          }}
        >
          {currentStep === 0 && (
            <Step1ChooseTemplate
              selectedTemplates={messages.map((m) => m.template)}
              onSelect={toggleTemplate}
              onNext={() => setCurrentStep(1)}
              onBack={() => router.push('/broadcasts')}
            />
          )}
          {currentStep === 1 && (
            <Step2SelectAudience
              audience={audience}
              onUpdate={setAudience}
              onNext={() => setCurrentStep(2)}
              onBack={() => setCurrentStep(0)}
            />
          )}
          {currentStep === 2 && current && (
            <>
              <p className="text-primary mb-3 text-sm font-medium">
                {editing + 1}/{messages.length} · {current.template.name} (
                {current.template.language})
              </p>
              <Step3Personalize
                key={current.template.id}
                template={current.template}
                variables={current.variables}
                onUpdate={(variables) => updateMessage({ variables })}
                headerMediaUrl={current.headerMediaUrl ?? ''}
                onHeaderMediaUrlChange={(headerMediaUrl) =>
                  updateMessage({ headerMediaUrl })
                }
                onNext={() =>
                  editing + 1 < messages.length
                    ? setEditing(editing + 1)
                    : setCurrentStep(3)
                }
                onBack={() =>
                  editing ? setEditing(editing - 1) : setCurrentStep(1)
                }
              />
            </>
          )}
          {currentStep === 3 && messages.length > 0 && (
            <Step4ScheduleSend
              name={name}
              onNameChange={setName}
              templates={messages.map((m) => m.template)}
              audience={audience}
              onSend={handleSend}
              onSaveDraft={handleSaveDraft}
              onBack={() => setCurrentStep(2)}
              isProcessing={isProcessing}
              progress={progress}
            />
          )}
        </div>
      </div>
    </div>
  );
}
