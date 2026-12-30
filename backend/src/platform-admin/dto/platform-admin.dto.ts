import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsHexColor, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { normalisiereEmail } from '../../auth/dto/auth.dto';

export const TARIFE = ['free', 'pro', 'pro_bono'] as const;
export const SUPPORT_MINUTEN = [30, 60, 120, 240] as const;

const getrimmt = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);
/** Weglassen ist erlaubt, `null` nicht (Pflichtspalten). */
const WennGesetzt = () => ValidateIf((_objekt: unknown, wert: unknown) => wert !== undefined);

export class CreateTenantDto {
  @ApiProperty({ example: 'Musterverein e. V.' }) @Transform(getrimmt) @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @ApiProperty({ example: 'musterverein' }) @IsString() @IsNotEmpty() @MaxLength(80) slug!: string;
  @ApiProperty({ example: 'vorstand@example.org', description: 'Wird Besitzer und Administrator; ohne bestätigtes Konto geht eine Einladung hinaus.' })
  @Transform(normalisiereEmail) @IsEmail() owner_email!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) owner_name?: string;
}

export class UpdateTenantDto {
  @ApiPropertyOptional() @WennGesetzt() @Transform(getrimmt) @IsString() @IsNotEmpty() @MaxLength(120) name?: string;
  @ApiPropertyOptional({ description: 'Ändert alle Adressen der Organisation; alte Links funktionieren danach nicht mehr.' })
  @WennGesetzt() @IsString() @IsNotEmpty() @MaxLength(80) slug?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @ApiPropertyOptional() @WennGesetzt() @IsHexColor() primary_color?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(2000) logo_url?: string | null;
  @ApiPropertyOptional({ enum: TARIFE }) @WennGesetzt() @IsIn(TARIFE) subscription_tier?: (typeof TARIFE)[number];
  @ApiPropertyOptional() @WennGesetzt() @IsInt() @Min(1) @Max(1_000_000) max_members?: number;
  @ApiPropertyOptional() @WennGesetzt() @IsBoolean() branding_enabled?: boolean;
  @ApiPropertyOptional({ format: 'uuid', description: 'Neuer Besitzer: Mitglied mit Konto; wird dabei Administrator.' })
  @WennGesetzt() @IsUUID() owner_member_id?: string;
}

export class AnonymizeTenantDto {
  @ApiProperty({ description: 'Kürzel der Organisation als Bestätigung' }) @IsString() @IsNotEmpty() @MaxLength(80) confirm!: string;
}

export class StartSupportDto {
  @ApiProperty({ example: 'Ticket: Termin lässt sich nicht speichern', description: 'Steht im Protokoll der Organisation.' })
  @Transform(getrimmt) @IsString() @Length(3, 500) reason!: string;
  @ApiProperty({ enum: SUPPORT_MINUTEN }) @IsIn(SUPPORT_MINUTEN) minutes!: (typeof SUPPORT_MINUTEN)[number];
}

export class ChangeAdminEmailDto {
  @ApiProperty() @Transform(normalisiereEmail) @IsEmail() email!: string;
  @ApiProperty() @IsString() @IsNotEmpty() currentPassword!: string;
}
