import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { VehicleType } from '@sac/shared-types';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ToOptionalBoolean } from '../../common/dto/transformers';

export const LICENSE_PLATE_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]{2,18}[A-Za-z0-9]$/;

export class CreateVehicleDto {
  @ApiProperty({ description: 'UUID de la vivienda dentro del residencial activo' })
  @IsUUID('4', { message: 'propertyId debe ser un UUID válido' })
  propertyId: string;

  @ApiPropertyOptional({
    description:
      'UUID del residente propietario del vehículo (para RESIDENT siempre se usa el usuario autenticado)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'ownerUserId debe ser un UUID válido' })
  ownerUserId?: string;

  @ApiProperty({ example: 'ABC-123-A', description: 'Placa vehicular única por residencial' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(20)
  @Matches(LICENSE_PLATE_REGEX, {
    message: 'Formato de placa inválido (use 4 a 20 caracteres alfanuméricos o guiones)',
  })
  licensePlate: string;

  @ApiPropertyOptional({ enum: VehicleType, default: VehicleType.CAR })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType = VehicleType.CAR;

  @ApiPropertyOptional({ example: 'Toyota' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  brand?: string;

  @ApiPropertyOptional({ example: 'Corolla' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  model?: string;

  @ApiPropertyOptional({ example: 'Gris metálico' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  color?: string;

  @ApiPropertyOptional({ example: 2024 })
  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2035)
  year?: number;
}

export class UpdateVehicleDto {
  @ApiPropertyOptional({ description: 'UUID de la vivienda destino dentro del mismo residencial' })
  @IsOptional()
  @IsUUID('4')
  propertyId?: string;

  @ApiPropertyOptional({ description: 'UUID del residente propietario (solo ADMIN/SUPERADMIN)' })
  @IsOptional()
  @IsUUID('4')
  ownerUserId?: string;

  @ApiPropertyOptional({ example: 'XYZ-789-B' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(20)
  @Matches(LICENSE_PLATE_REGEX, {
    message: 'Formato de placa inválido (use 4 a 20 caracteres alfanuméricos o guiones)',
  })
  licensePlate?: string;

  @ApiPropertyOptional({ enum: VehicleType })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  brand?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  model?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2035)
  year?: number;
}

export class ToggleVehicleStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

export class QueryVehiclesDto {
  @ApiPropertyOptional({ description: 'Búsqueda por placa, marca, modelo, residente o vivienda' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  propertyId?: string;

  @ApiPropertyOptional({ enum: VehicleType })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @ApiPropertyOptional()
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
