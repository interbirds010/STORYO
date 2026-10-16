import { z } from "zod";
export const text = z.string().min(1).max(30000);
export const sourceSchema = z
  .object({
    url: z
      .string()
      .url()
      .regex(/^https?:\/\//)
      .max(2000),
    title: z.string().min(1).max(400),
    publisher: z.string().max(200),
    publishedAt: z.string().max(80),
    quote: z.string().min(12).max(500),
  })
  .strict();
export const topicSchema = z
  .object({
    id: z.string().min(1).max(80),
    question: z.string().min(5).max(220),
    audience: z.string().max(400),
    basis: z.string().max(1200),
    interest: z.number().int().min(1).max(5),
    storyPotential: z.number().int().min(1).max(5),
    revenuePotential: z.number().int().min(1).max(5),
    uncertainties: z.array(z.string().max(600)).max(8),
    sources: z.array(sourceSchema).min(1).max(2),
  })
  .strict();
export const discoverySchema = z
  .object({ topics: z.array(topicSchema).length(10) })
  .strict();
export const researchSchema = z
  .object({
    sources: z.array(sourceSchema).min(1).max(6),
    claims: z
      .array(
        z
          .object({
            id: z.string(),
            text: z.string().min(5).max(1500),
            sourceUrls: z
              .array(
                z
                  .string()
                  .url()
                  .regex(/^https?:\/\//),
              )
              .min(1)
              .max(3),
            quote: z.string().min(12).max(500),
            limitations: z.string().max(1200),
            status: z.enum(["supported", "uncertain"]),
          })
          .strict(),
      )
      .min(2)
      .max(10),
    summary: z.string().max(3000),
    uncertainties: z.array(z.string().max(1000)).max(10),
  })
  .strict();
export const storySchema = z
  .object({
    stories: z
      .array(
        z
          .object({
            id: z.string().max(80),
            title: z.string().min(5).max(220),
            pattern: z.string().max(100),
            promise: z.string().max(700),
            question: z.string().max(500),
            outline: z.array(z.string().max(700)).min(3).max(8),
            ending: z.string().max(700),
            claimIds: z.array(z.string()).min(1).max(10),
          })
          .strict(),
      )
      .length(3),
  })
  .strict();
export const draftSchema = z
  .object({
    title: z.string().min(5).max(220),
    content: z.string().min(500).max(25000),
  })
  .strict();
export const reviewSchema = z
  .object({
    findings: z
      .array(
        z
          .object({
            claim: z.string().max(1500),
            status: z.enum([
              "supported",
              "interpretation",
              "uncertain",
              "unsupported",
            ]),
            sourceUrls: z
              .array(
                z
                  .string()
                  .url()
                  .regex(/^https?:\/\//),
              )
              .max(5),
            note: z.string().max(1200),
            passageIds: z.array(z.string().max(40)).max(5),
          })
          .strict(),
      )
      .min(1)
      .max(25),
    summary: z.string().max(2500),
    needsChanges: z.boolean(),
    requiredCaveats: z.array(z.string().max(1000)).max(10),
  })
  .strict();
export const imagesSchema = z
  .object({
    images: z
      .array(
        z
          .object({
            id: z.string().max(80),
            role: z.string().max(300),
            placement: z.number().int().min(1).max(100),
            kind: z.enum(["illustration", "photo", "chart"]),
            description: z.string().max(900),
            prompt: z.string().max(3000),
            caption: z.string().max(1000),
          })
          .strict(),
      )
      .min(1)
      .max(4),
  })
  .strict();
export const partialSchema = z
  .object({ replacement: z.string().min(1).max(10000) })
  .strict();
export const jobRequest = z
  .object({
    task: z.enum([
      "discover",
      "research",
      "stories",
      "draft",
      "factcheck",
      "edit",
      "partial",
      "images",
    ]),
    workspaceId: z.string().uuid().optional(),
    versionId: z.string().uuid().optional(),
    selection: z.string().min(1).max(8000).optional(),
    instruction: z.string().max(2000).optional(),
    preserveCurrent: z.boolean().optional(),
    model: z
      .enum(["gpt-6.1-sol", "gpt-6-sol", "gpt-6-luna"])
      .default("gpt-6.1-sol"),
    effort: z.enum(["low", "medium", "high"]).default("medium"),
  })
  .strict()
  .refine(
    (r) =>
      r.preserveCurrent === undefined || ["draft", "edit"].includes(r.task),
    {
      message: "비교용 저장은 작가·편집 원고에만 사용할 수 있습니다.",
    },
  );
