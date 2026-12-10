import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ToOptionalBoolean } from '../../common/dto/transformers';

export class CreateAuthorizedContactDto {
  @ApiProperty({ description: 'UUID de la vivienda dentro del residencial activo' })
  @IsUUID('4')
  propertyId: string;

  @ApiProperty({ example: 'María Elena Torres' })
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  fullName: string;

  @ApiProperty({ example: '+52 477 888 9900' })
  @IsString()
  @MinLength(7)
  @MaxLength(30)
  phone: string;

  @ApiPropertyOptional({ example: 'maria.torres@ejemplo.com' })
  @IsOptional()
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email?: string;

  @ApiProperty({ example: 'Familiar de emergencia' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  relationship: string;

  @ApiPropertyOptional({ example: 'Autorizada para recoger paquetería y emergencias' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ example: '2026-01-01T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  validFrom?: string | null;

  @ApiPropertyOptional({ example: '2027-01-01T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  validUntil?: string | null;
}

export class UpdateAuthorizedContactDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(7)
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  relationship?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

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

export class ToggleAuthorizedContactStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

export class QueryAuthorizedContactsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Filtra únicamente contactos vigentes a la fecha actual' })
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
