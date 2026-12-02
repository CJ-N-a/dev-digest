/* CreateSkillModal — "Create skill from conventions". Loads the server draft
   built from the accepted conventions (writes nothing), lets the user edit
   name / description / enabled / markdown body, then creates a
   `convention` / `extracted` skill. Cancel writes nothing. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, TextInput, Textarea, Toggle } from "@devdigest/ui";
import { SkillInput } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useConventionSkillDraft, useCreateConventionSkill } from "@/lib/hooks/conventions";
import { useToast } from "@/lib/toast";
import { MODAL_WIDTH } from "../../constants";
import { s } from "./styles";

interface Draft {
  name: string;
  description: string;
  body: string;
  enabled: boolean;
}
type FieldErrors = Partial<Record<"name" | "description" | "body", true>>;

function validate(d: Draft): FieldErrors {
  const res = SkillInput.pick({ name: true, description: true, body: true }).safeParse(d);
  if (res.success) return {};
  const out: FieldErrors = {};
  for (const i of res.error.issues) {
    const f = i.path[0];
    if (f === "name" || f === "description" || f === "body") out[f] = true;
  }
  return out;
}

export interface CreateSkillModalProps {
  repoId: string;
  repoName: string;
  /** Subset of accepted conventions for this skill; omitted = all accepted. */
  conventionIds?: string[];
  onClose: () => void;
  onCreated?: () => void;
}

export function CreateSkillModal({ repoId, repoName, conventionIds, onClose, onCreated }: CreateSkillModalProps) {
  const t = useTranslations("conventions");
  const toast = useToast();
  const draftReq = useConventionSkillDraft(repoId);
  const createReq = useCreateConventionSkill(repoId);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [ids, setIds] = React.useState<string[]>([]);
  const [errors, setErrors] = React.useState<FieldErrors>({});

  const { mutate: loadDraft } = draftReq;
  const idsKey = conventionIds?.join(",") ?? "";
  React.useEffect(() => {
    loadDraft(idsKey ? idsKey.split(",") : undefined, {
      onSuccess: (d) => {
        setDraft({ name: d.name, description: d.description, body: d.body, enabled: d.enabled });
        setIds(d.convention_ids);
      },
    });
  }, [loadDraft, idsKey]);

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const create = () => {
    if (!draft) return;
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    createReq.mutate(
      { ...draft, convention_ids: ids },
      {
        onSuccess: (skill) => {
          toast.success(t("modal.createdToast", { name: skill.name }));
          onCreated?.();
          onClose();
        },
      },
    );
  };

  const nameTaken = createReq.error instanceof ApiError && createReq.error.status === 409;

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("modal.title")}
      subtitle={t("modal.subtitle", { count: ids.length, repo: repoName })}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <span style={s.spacer} />
          <Button kind="ghost" onClick={onClose}>
            {t("modal.cancel")}
          </Button>
          <Button kind="primary" icon="Sparkles" onClick={create} disabled={!draft || createReq.isPending}>
            {createReq.isPending ? t("modal.creating") : t("modal.create")}
          </Button>
        </div>
      }
    >
      {!draft ? (
        <div style={s.loading} role={draftReq.isError ? "alert" : undefined}>
          {draftReq.isError ? draftReq.error.message : t("modal.loading")}
        </div>
      ) : (
        <div style={s.body}>
          {createReq.isError && !nameTaken && (
            <div role="alert" style={s.errorBanner}>
              {createReq.error.message}
            </div>
          )}
          <FormField label={t("modal.name")} hint={t("modal.nameHint")} required>
            <TextInput value={draft.name} onChange={(name) => set({ name })} aria-label={t("modal.name")} mono />
            {(errors.name || nameTaken) && (
              <div role="alert" style={s.fieldError}>
                {nameTaken ? t("modal.nameTaken") : t("modal.nameError")}
              </div>
            )}
          </FormField>
          <FormField label={t("modal.description")} required>
            <TextInput
              value={draft.description}
              onChange={(description) => set({ description })}
              aria-label={t("modal.description")}
            />
            {errors.description && <div style={s.fieldError}>{t("modal.descriptionError")}</div>}
          </FormField>
          <FormField label={t("modal.enabled")} hint={t("modal.enabledHint")}>
            <div style={s.toggleRow}>
              <Toggle on={draft.enabled} onChange={(enabled) => set({ enabled })} />
            </div>
          </FormField>
          <FormField label={t("modal.body")} required>
            <Textarea value={draft.body} onChange={(body) => set({ body })} rows={14} mono />
            {errors.body && <div style={s.fieldError}>{t("modal.bodyError")}</div>}
          </FormField>
        </div>
      )}
    </Modal>
  );
}

