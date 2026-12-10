import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ResidentRelationship } from '@sac/shared-types';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { ToOptionalBoolean } from '../../common/dto/transformers';

export class CreatePropertyResidentDto {
  @ApiProperty({ description: 'UUID de la vivienda dentro del residencial activo' })
  @IsUUID('4')
  propertyId: string;

  @ApiProperty({ description: 'UUID del usuario a asociar como residente' })
  @IsUUID('4')
  userId: string;

  @ApiProperty({ enum: ResidentRelationship, default: ResidentRelationship.OWNER })
  @IsEnum(ResidentRelationship)
  relationship: ResidentRelationship;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean = false;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  canCreateInvitations?: boolean = true;

  @ApiPropertyOptional({
    description: 'Fecha de inicio de vigencia (ej. contrato de arrendamiento)',
    example: '2026-01-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  validFrom?: string | null;

  @ApiPropertyOptional({
    description: 'Fecha de fin de vigencia',
    example: '2027-01-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  validUntil?: string | null;
}

export class UpdatePropertyResidentDto {
  @ApiPropertyOptional({ enum: ResidentRelationship })
  @IsOptional()
  @IsEnum(ResidentRelationship)
  relationship?: ResidentRelationship;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canCreateInvitations?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validFrom?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validUntil?: string | null;
}

export class ToggleResidentStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

export class QueryResidentsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: ResidentRelationship })
  @IsOptional()
  @IsEnum(ResidentRelationship)
  relationship?: ResidentRelationship;

  @ApiPropertyOptional()
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Filtra únicamente residentes vigentes a la fecha actual' })
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  onlyCurrentlyValid?: boolean;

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
