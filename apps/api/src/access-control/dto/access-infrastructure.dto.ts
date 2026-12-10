import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointType,
} from '@sac/shared-types';
import { ToOptionalBoolean } from '../../common/dto/transformers';

const CODE_REGEX = /^[A-Za-z0-9_-]{2,40}$/;
const SERIAL_REGEX = /^[A-Za-z0-9._:-]{3,100}$/;

export class CreateAccessPointDto {
  @ApiProperty({ example: 'Caseta Norte', description: 'Nombre del punto de acceso (único por residencial)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({
    example: 'NORTH_GATE',
    description: 'Código único del punto de acceso (autogenerado si se omite)',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CODE_REGEX, {
    message: 'El código debe tener entre 2 y 40 caracteres alfanuméricos, guiones o guiones bajos',
  })
  code?: string;

  @ApiProperty({ enum: AccessPointType, default: AccessPointType.MAIN_GATE })
  @IsEnum(AccessPointType)
  type!: AccessPointType;

  @ApiPropertyOptional({ maxLength: 500, example: 'Acceso vehicular norte para residentes y visitas' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    description: 'Configuración administrativa no sensible (sin secretos ni credenciales)',
  })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

export class UpdateAccessPointDto {
  @ApiPropertyOptional({ example: 'Caseta Norte Principal' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'NORTH_GATE' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(CODE_REGEX, {
    message: 'El código debe tener entre 2 y 40 caracteres alfanuméricos, guiones o guiones bajos',
  })
  code?: string;

  @ApiPropertyOptional({ enum: AccessPointType })
  @IsOptional()
  @IsEnum(AccessPointType)
  type?: AccessPointType;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown> | null;
}

export class ToggleAccessPointStatusDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  isActive!: boolean;
}

export class CreateAccessDeviceDto {
  @ApiProperty({ example: 'Escáner QR Caseta Principal' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ description: 'ID del punto de acceso del mismo residencial' })
  @IsUUID()
  accessPointId!: string;

  @ApiProperty({ enum: AccessDeviceType, default: AccessDeviceType.QR_SCANNER })
  @IsEnum(AccessDeviceType)
  deviceType!: AccessDeviceType;

  @ApiPropertyOptional({
    example: 'DEV-QR-001',
    description: 'Identificador o número de serie único por residencial',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(SERIAL_REGEX, {
    message: 'El identificador/serie debe tener entre 3 y 100 caracteres válidos (letras, números, . _ : -)',
  })
  serialNumber?: string;

  @ApiPropertyOptional({ enum: AccessDeviceStatus, default: AccessDeviceStatus.OFFLINE })
  @IsOptional()
  @IsEnum(AccessDeviceStatus)
  operationalStatus?: AccessDeviceStatus;

  @ApiPropertyOptional({
    description: 'Configuración administrativa no sensible (sin secretos ni credenciales)',
  })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

export class UpdateAccessDeviceDto {
  @ApiPropertyOptional({ example: 'Escáner QR Carril 1' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ enum: AccessDeviceType })
  @IsOptional()
  @IsEnum(AccessDeviceType)
  deviceType?: AccessDeviceType;

  @ApiPropertyOptional({ example: 'DEV-QR-001' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? (value.trim() ? value.trim().toUpperCase() : null) : value,
  )
  @IsString()
  @Matches(SERIAL_REGEX, {
    message: 'El identificador/serie debe tener entre 3 y 100 caracteres válidos (letras, números, . _ : -)',
  })
  serialNumber?: string | null;

  @ApiPropertyOptional({ enum: AccessDeviceStatus })
  @IsOptional()
  @IsEnum(AccessDeviceStatus)
  operationalStatus?: AccessDeviceStatus;

  @ApiPropertyOptional({ description: 'Fecha/hora ISO 8601 de última actividad administrativa' })
  @IsOptional()
  @IsDateString()
  lastSeenAt?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown> | null;
}

export class ReassignAccessDeviceDto {
  @ApiProperty({ description: 'ID del nuevo punto de acceso activo dentro del mismo residencial' })
  @IsUUID()
  accessPointId!: string;
}

export class ToggleAccessDeviceStatusDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  isActive!: boolean;
}

export class QueryAccessDevicesDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Buscar por nombre o identificador/serie' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accessPointId?: string;

  @ApiPropertyOptional({ enum: AccessDeviceType })
  @IsOptional()
  @IsEnum(AccessDeviceType)
  deviceType?: AccessDeviceType;

  @ApiPropertyOptional({ enum: AccessDeviceStatus })
  @IsOptional()
  @IsEnum(AccessDeviceStatus)
  operationalStatus?: AccessDeviceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @ToOptionalBoolean()
  isActive?: boolean;
}
