package com.dijia478.visualization.service.impl;

import com.alibaba.fastjson2.JSONObject;
import com.dijia478.visualization.bean.WorkCostDataDTO;

import java.math.BigDecimal;
import java.math.MathContext;
import java.util.HashMap;
import java.util.Map;

/**
 * 只为有明细的历史记录还原快速测算分。与前端 workCost/js/health.js 的基础项保持一致。
 *
 * @author dijia478
 * @date 2026/12/31
 */
final class LegacyWorkCostScore {

    private static final String DAILY_PAY = "num1";
    private static final String WORK = "num2";
    private static final String COMMUTE = "num3";
    private static final String REST = "num4";
    private static final String ENVIRONMENT = "num6";
    private static final String TEAM = "num8";
    private static final String START = "num10";
    private static final String SCHEDULE = "num11";
    private static final Map<String, Integer> WORKDAYS = new HashMap<>();
    private static final int HOURS_IN_DAY = 24;
    private static final BigDecimal DAILY_PAY_LIMIT = BigDecimal.valueOf(WorkCostDataDTO.MAX_DAILY_PAY);
    private static final double MIN_START = 0.7;
    private static final double MAX_START = 1.1;
    private static final double MIN_ENVIRONMENT = 0.8;
    private static final double MAX_ENVIRONMENT = 1.1;
    private static final double MIN_TEAM = 0.95;
    private static final double MAX_TEAM = 1.05;
    private static final int FULL_SCORE = 100;
    private static final int NEUTRAL_SCORE = 50;
    private static final int REFERENCE_RATE = 35;
    private static final int REFERENCE_HOURS = 220;
    private static final int BASE_TIME = 60;
    private static final int START_WEIGHT = 50;
    private static final int BASE_COMFORT = 35;
    private static final int MAX_REST_POINTS = 30;
    private static final int REST_WEIGHT = 90;
    private static final int ENVIRONMENT_WEIGHT = 60;
    private static final int TEAM_WEIGHT = 240;
    private static final int INCOME_WEIGHT = 35;
    private static final int TIME_WEIGHT = 25;
    private static final int ENERGY_WEIGHT = 20;
    private static final int COMFORT_WEIGHT = 10;
    private static final int GROWTH_WEIGHT = 10;
    private static final double ROUNDING_TOLERANCE = 1E-9;

    static {
        WORKDAYS.put("1.3", 16);
        WORKDAYS.put("1.2", 18);
        WORKDAYS.put("1.1", 20);
        WORKDAYS.put("1", 22);
        WORKDAYS.put("0.8", 24);
        WORKDAYS.put("0.7", 26);
        WORKDAYS.put("0.6", 28);
        WORKDAYS.put("0.5", 30);
    }

    private LegacyWorkCostScore() {
    }

    /** 旧版仅存日薪，按日薪入口换算。缺失必要的客观信息时无法推算。 */
    static BigDecimal calculate(JSONObject row) {
        BigDecimal daily = row.getBigDecimal(DAILY_PAY);
        BigDecimal schedule = row.getBigDecimal(SCHEDULE);
        Integer days = schedule == null ? null : WORKDAYS.get(schedule.stripTrailingZeros().toString());
        if (days == null || daily == null || daily.signum() < 0 || daily.compareTo(DAILY_PAY_LIMIT) > 0) {
            return null;
        }
        double work = number(row, WORK, Double.NaN);
        double commute = number(row, COMMUTE, Double.NaN);
        double rest = number(row, REST, Double.NaN);
        double start = number(row, START, Double.NaN);
        double environment = number(row, ENVIRONMENT, 1);
        double team = number(row, TEAM, 1);
        double hours = work + commute;
        if (!(work > 0 && commute >= 0 && hours <= HOURS_IN_DAY && rest >= 0 && rest <= work
            && start >= MIN_START && start <= MAX_START
            && environment >= MIN_ENVIRONMENT && environment <= MAX_ENVIRONMENT
            && team >= MIN_TEAM && team <= MAX_TEAM)) {
            return null;
        }
        double rate = daily.divide(BigDecimal.valueOf(hours), MathContext.DECIMAL64).doubleValue();
        int income = points(FULL_SCORE * rate * rate / (rate * rate + REFERENCE_RATE * REFERENCE_RATE));
        int time = points(BASE_TIME + (REFERENCE_HOURS - hours * days) / 2 + (start - 1) * START_WEIGHT);
        int comfort = points(BASE_COMFORT + Math.min(MAX_REST_POINTS, REST_WEIGHT * rest / work)
            + (environment - 1) * ENVIRONMENT_WEIGHT + (team - 1) * TEAM_WEIGHT);

        int hundredths = income * INCOME_WEIGHT + time * TIME_WEIGHT + comfort * COMFORT_WEIGHT
            + NEUTRAL_SCORE * (ENERGY_WEIGHT + GROWTH_WEIGHT);
        return BigDecimal.valueOf(hundredths, 2);
    }

    private static double number(JSONObject row, String name, double fallback) {
        String value = row.getString(name);
        return value == null ? fallback : Double.parseDouble(value);
    }

    private static int points(double value) {
        return (int) Math.min(FULL_SCORE, Math.max(0, Math.round(value + ROUNDING_TOLERANCE)));
    }
}
