import { defineRpc } from "@omp-desktop/plugin";
import { z } from "zod";

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/);
const answerId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const topicKey = z.strictObject({ slug });
const BlockSchema = z.looseObject({
  t: z.enum(["text", "view", "fold", "img", "saved", "file"]),
  md: z.string().optional(), title: z.string().optional(), alt: z.string().optional(),
  kind: z.string().optional(), svg: z.string().optional(), path: z.string().optional(),
  name: z.string().optional(), note: z.string().optional(), kept: z.string().optional(),
});
const AnswerSchema = z.looseObject({
  id: answerId, q: z.string(), at: z.string(), blocks: z.array(BlockSchema),
  thread: z.string().optional(), interrupted: z.boolean().optional(),
  anchor: z.looseObject({ qa: answerId, text: z.string() }).optional(),
  retell: z.looseObject({ qa: answerId }).optional(),
  lesson: z.looseObject({ part: z.string().optional(), raw: z.string().optional() }).optional(),
  extra: z.array(z.looseObject({ blocks: z.array(BlockSchema).optional() })).optional(),
});
const TopicSchema = z.looseObject({
  slug, title: z.string(), projectId: z.string().optional(), scope: z.string().optional(),
  learner: z.string().optional(), brief: z.string().optional(), starters: z.array(z.string()).optional(),
  sources: z.array(z.looseObject({ path: z.string().optional(), url: z.string().optional(), note: z.string().optional() })).optional(),
  course: z.looseObject({
    name: z.string(), id: z.string().optional(), teacher: z.string().optional(),
    no: z.number().optional(), duration: z.string().optional(), video: z.string().optional(),
  }).optional(),
});
const SummarySchema = TopicSchema.extend({ count: z.number().int().nonnegative(), at: z.string(), directory: z.string() });

export type Block = z.infer<typeof BlockSchema>;
export type Answer = z.infer<typeof AnswerSchema>;
export type Topic = z.infer<typeof TopicSchema>;
export type TopicSummary = z.infer<typeof SummarySchema>;

export { BlockSchema as blockSchema, AnswerSchema as answerSchema, TopicSchema as topicSchema };

export const listHistory = defineRpc({ name: "vibe-learning.history", input: z.strictObject({}), output: z.array(SummarySchema) });
export const openTopic = defineRpc({
  name: "vibe-learning.open",
  input: z.union([topicKey, z.strictObject({ projectId: z.string().min(1).max(4096), title: z.string().min(1).max(1024) })]),
  output: z.strictObject({ topic: TopicSchema, answers: z.array(AnswerSchema), directory: z.string() }),
});
export const saveAnswer = defineRpc({
  name: "vibe-learning.save", input: z.strictObject({ slug, answer: AnswerSchema }), output: z.null(),
});
export const archiveTopic = defineRpc({ name: "vibe-learning.archive", input: topicKey, output: z.null() });
export const readAsset = defineRpc({
  name: "vibe-learning.asset", input: z.strictObject({ slug, kind: z.enum(["notes", "image"]), name: z.string().min(1).max(1024) }), output: z.string(),
});
export const showVideo = defineRpc({ name: "vibe-learning.video", input: topicKey, output: z.null() });
export const openSource = defineRpc({ name: "vibe-learning.source", input: z.url({ protocol: /^https?$/ }).max(4096), output: z.null() });
