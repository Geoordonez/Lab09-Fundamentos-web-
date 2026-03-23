import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import type { Property, PropertyFilters, CreatePropertyInput, UpdatePropertyInput } from '../types/property.js';

const adapter = new PrismaBetterSqlite3({ url: 'file:./prisma/dev.db' });
const prisma = new PrismaClient({ adapter });

// ... (se mantienen tus interfaces y transformadores toProperty / toPrismaData)
interface PrismaProperty {
  id: string; title: string; description: string; propertyType: string;
  operationType: string; price: number; address: string; city: string;
  bedrooms: number; bathrooms: number; area: number; amenities: string;
  images: string; createdAt: Date; updatedAt: Date;
}

function toProperty(dbProperty: PrismaProperty): Property {
  return {
    id: dbProperty.id,
    title: dbProperty.title,
    description: dbProperty.description,
    propertyType: dbProperty.propertyType as Property['propertyType'],
    operationType: dbProperty.operationType as Property['operationType'],
    price: dbProperty.price,
    address: dbProperty.address,
    city: dbProperty.city,
    bedrooms: dbProperty.bedrooms,
    bathrooms: dbProperty.bathrooms,
    area: dbProperty.area,
    amenities: JSON.parse(dbProperty.amenities) as Property['amenities'],
    images: JSON.parse(dbProperty.images) as Property['images'],
    createdAt: dbProperty.createdAt.toISOString(),
    updatedAt: dbProperty.updatedAt.toISOString(),
  };
}

function toPrismaData(data: any): Record<string, unknown> {
  const result: Record<string, unknown> = { ...data };
  if ('amenities' in data && data.amenities) result.amenities = JSON.stringify(data.amenities);
  if ('images' in data && data.images) result.images = JSON.stringify(data.images);
  return result;
}

// =============================================================================
// REPOSITORIO CON GETSTATS
// =============================================================================

export const propertyRepository = {
  async findAll(filters?: PropertyFilters, page: number = 1, limit: number = 10): Promise<{ data: Property[], total: number }> {
    const where = buildWhereClause(filters);
    const skip = (page - 1) * limit;
    const [dbProperties, total] = await Promise.all([
      prisma.property.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' } }),
      prisma.property.count({ where }),
    ]);
    return { data: dbProperties.map(toProperty), total };
  },

  /**
   * NUEVO: getStats para la Parte 2 del Lab
   * Usa agrupamiento y agregación de Prisma
   */
  async getStats() {
    // 1. Obtener conteo por tipo y precios promedio por tipo
    const groupStats = await prisma.property.groupBy({
      by: ['propertyType'],
      _count: { _all: true },
      _avg: { price: true },
    });

    // 2. Obtener min/max y total global
    const aggregates = await prisma.property.aggregate({
      _count: { _all: true },
      _min: { price: true },
      _max: { price: true },
    });

    // Formatear la respuesta para que sea fácil de leer en el JSON
    const countByType = groupStats.reduce((acc, curr) => {
      acc[curr.propertyType] = curr._count._all;
      return acc;
    }, {} as Record<string, number>);

    const avgPriceByType = groupStats.reduce((acc, curr) => {
      acc[curr.propertyType] = Math.round(curr._avg.price || 0);
      return acc;
    }, {} as Record<string, number>);

    return {
      totalProperties: aggregates._count._all,
      priceRange: {
        min: aggregates._min.price || 0,
        max: aggregates._max.price || 0,
      },
      countByType,
      avgPriceByType,
    };
  },

  async findById(id: string) {
    const p = await prisma.property.findUnique({ where: { id } });
    return p ? toProperty(p) : null;
  },

  async create(data: CreatePropertyInput) {
    const p = await prisma.property.create({ data: toPrismaData(data) as any });
    return toProperty(p);
  },

  async update(id: string, data: UpdatePropertyInput) {
    const p = await prisma.property.update({ where: { id }, data: toPrismaData(data) });
    return toProperty(p);
  },

  async delete(id: string) {
    try {
      await prisma.property.delete({ where: { id } });
      return true;
    } catch { return false; }
  }
};

// ... (se mantiene buildWhereClause abajo)
function buildWhereClause(filters?: PropertyFilters): Record<string, unknown> {
  if (!filters) return {};
  const where: Record<string, unknown> = {};
  if (filters.propertyType) where.propertyType = filters.propertyType;
  if (filters.operationType) where.operationType = filters.operationType;
  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    where.price = {};
    if (filters.minPrice !== undefined) (where.price as any).gte = filters.minPrice;
    if (filters.maxPrice !== undefined) (where.price as any).lte = filters.maxPrice;
  }
  if (filters.minBedrooms !== undefined) where.bedrooms = { gte: filters.minBedrooms };
  if (filters.city) where.city = { contains: filters.city };
  if (filters.search) {
    where.OR = [
      { title: { contains: filters.search } },
      { description: { contains: filters.search } },
      { address: { contains: filters.search } },
      { city: { contains: filters.search } },
    ];
  }
  return where;
}