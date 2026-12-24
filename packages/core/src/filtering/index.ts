export type {
  FilterExpression,
  FilterGroup,
  FilterLeaf,
  FilterOperator,
  FilterLeafValue,
  OperatorDefinition,
  OperatorTypeAxis,
  ValueInputKind,
} from './types';
export {
  defineOperator,
  getOperatorDefinition,
  listOperators,
  operatorRegistry,
} from './operatorRegistry';
export { evaluateFilterExpression, isFilterActive, isFilterExpressionEqual } from './evaluator';
export type { ColumnFilterContext, EvaluateFilterExpressionOptions } from './evaluator';
export { createPredicate, filterRows } from './rows';
export type { FieldDef, FieldType, FieldOption, RowFilterOptions } from './rows';

// Registers the built-in operators at module load. Must stay a value import.
import './builtins';
