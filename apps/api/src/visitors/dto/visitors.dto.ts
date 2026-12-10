import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ToOptionalBoolean } from '../../common/dto/transformers';

export class CreateVisitorDto {
  @ApiProperty({ example: 'Javier Morales Pérez' })
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  fullName: string;

  @ApiPropertyOptional({ example: '+52 477 321 6540' })
  @IsOptional()
  @IsString()
  @MinLength(7)
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({ example: 'javier.morales@ejemplo.com' })
  @IsOptional()
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ example: 'INE', description: 'Tipo de identificación opcional' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  documentType?: string;

  @ApiPropertyOptional({
    example: '4821',
    description: 'Últimos dígitos del documento únicamente (evitar documento completo)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  documentLast4?: string;

  @ApiPropertyOptional({ example: 'Técnico de internet autorizado' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateVisitorDto {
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
  @MaxLength(40)
  documentType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  documentLast4?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ToggleVisitorStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

export class QueryVisitorsDto {
  @ApiPropertyOptional({ description: 'Búsqueda por nombre o teléfono' })
  @IsOptional()
  @IsString()
  search?: string;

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
