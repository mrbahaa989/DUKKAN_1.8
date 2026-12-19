import { ArrayMaxSize, IsArray, IsInt, IsObject, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
export class SyncEventDto {
  @IsString() @MaxLength(4096) actorGrant!: string;
  @IsUUID() eventId!: string;
  @IsUUID() deviceId!: string;
  @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) sequence!: number;
  @IsString() @MaxLength(80) type!: string;
  @IsUUID() entityId!: string;
  @IsObject() payload!: Record<string, unknown>;
  @IsString() occurredAt!: string;
}
export class PushDto {
  @IsUUID() deviceId!: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SyncEventDto) events!: SyncEventDto[];
}
