import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import type { Prisma } from '@prisma/client';

const IS_PG = /^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL ?? '');

/** Explore gallery: curated, trusted templates. */
export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const url = new URL(req.url);
  const category = url.searchParams.get('category') ?? '';
  const q = url.searchParams.get('q') ?? '';
  const titleFilter = (IS_PG ? { contains: q, mode: 'insensitive' } : { contains: q }) as Prisma.StringFilter;

  const templates = await prisma.artifact.findMany({
    where: {
      isTemplate: true,
      ...(category ? { category } : {}),
      ...(q ? { title: titleFilter } : {}),
    },
    orderBy: [{ category: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, title: true, description: true, type: true, category: true, updatedAt: true },
  });

  const categories = Array.from(new Set((await prisma.artifact.findMany({ where: { isTemplate: true }, select: { category: true } })).map((t) => t.category).filter(Boolean))) as string[];

  return Response.json({ templates, categories });
}
