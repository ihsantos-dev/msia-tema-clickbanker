import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const blog = defineCollection({
    loader: glob({
        pattern: '**/*.{md,mdx}',
        base: './src/content/blog',
    }),
    schema: z.object({
        title: z.string(),
        description: z.string(),
        pubDate: z.coerce.date(),
        // Rascunhos são mantidos no CMS, mas não devem ser publicados no site.
        draft: z.boolean().default(false),
        updatedDate: z.coerce.date().optional(),
        heroImage: z.string().optional(),
        category: z.string().optional(),
        author: z.string().optional(),
        order: z.number().optional(),
        productSlug: z.string().optional(),
        comparedProductSlugs: z.array(z.string()).optional(),
        featuredProductSlugs: z.array(z.string()).optional(),
        affiliate: z.boolean().default(true),
        videoUrl: z.string().optional(),
        videoPosition: z.enum(['hero', 'after-hero', 'inline']).optional(),
    }),
});

export const collections = { blog };
