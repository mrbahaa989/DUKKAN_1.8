import { ArrayMaxSize, IsArray, IsNumber, IsString, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class OpeningBalanceLineDto {
  @IsUUID() productId!: string;
  @IsNumber() @Min(0) @Max(1000000000) quantity!: number;
  @IsNumber() @Min(0) @Max(9999999999.9999) unitCost!: number;
}
export class OpeningBalancesDto {
  @IsUUID() branchId!: string;
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => OpeningBalanceLineDto) balances!: OpeningBalanceLineDto[];
}
