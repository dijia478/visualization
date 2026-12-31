package com.dijia478.visualization.service.impl;

import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONObject;
import com.dijia478.visualization.bean.WorkCostDataDTO;
import com.dijia478.visualization.bean.WorkCostRankingVO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.FileSystemResource;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 文件榜单按浏览器替换、同分及历史格式回归。
 *
 * @author dijia478
 * @date 2026/12/30
 */
class WorkCostServiceImplTest {

    private static final String FIRST_VISITOR = "SUMcdvD9QzCo4cU8ZY7jdA";
    private static final String SECOND_VISITOR = "K0ROjao4TbGWVuSOef8mcQ";

    @TempDir
    Path directory;
    private Path file;
    private WorkCostServiceImpl service;

    @BeforeEach
    void setUp() throws IOException {
        file = directory.resolve("workCostData.json");
        Files.write(file, "{}".getBytes(StandardCharsets.UTF_8));
        service = new WorkCostServiceImpl(new FileSystemResource(file));
    }

    @Test
    void replacesScoreAndDetailsEvenWhenScoreDrops() throws IOException {
        WorkCostRankingVO first = service.save(FIRST_VISITOR, entry("3.00"));
        assertEquals(1, first.getTotal());
        assertEquals("0.00%", first.getPercent());
        service.save(SECOND_VISITOR, entry("2.00"));
        WorkCostDataDTO changed = entry("1.00");
        changed.setNum1("318.50");
        WorkCostRankingVO replaced = service.save(FIRST_VISITOR, changed);

        assertEquals(2, replaced.getTotal());
        assertEquals(2, replaced.getRank());
        assertEquals("0.00%", replaced.getPercent());
        assertEquals(replaced, service.save(FIRST_VISITOR, changed));
        JSONObject stored = JSON.parseObject(Files.readAllBytes(file));
        assertEquals(2, stored.size());
        assertEquals(changed, JSON.parseObject(stored.getString(FIRST_VISITOR), WorkCostDataDTO.class));
        WorkCostServiceImpl reopened = new WorkCostServiceImpl(new FileSystemResource(file));
        WorkCostRankingVO renewed = reopened.save(SECOND_VISITOR, entry("2.00"));
        assertEquals(2, renewed.getTotal());
        assertEquals("50.00%", renewed.getPercent());
    }

    @Test
    void preservesLegacyStringEntriesAndDoesNotCountTiesAsLower() throws IOException {
        JSONObject legacy = new JSONObject();
        legacy.put("192.0.2.1", JSON.toJSONString(entry("1.50")));
        legacy.put("192.0.2.2", JSON.toJSONString(entry("2.0")));
        Files.write(file, JSON.toJSONBytes(legacy));

        WorkCostRankingVO tied = service.save(FIRST_VISITOR, entry("2.00"));
        assertEquals(1, tied.getRank());
        assertEquals(3, tied.getTotal());
        assertEquals("33.33%", tied.getPercent());
        JSONObject stored = JSON.parseObject(Files.readAllBytes(file));
        stored.remove(FIRST_VISITOR);
        assertEquals(legacy, stored);
        assertEquals(3, service.save(FIRST_VISITOR, entry("1.75")).getTotal());
    }

    @Test
    void refusesToReplaceUnreadableDataWithAnEmptyBoard() throws IOException {
        byte[] unreadable = "null".getBytes(StandardCharsets.UTF_8);
        Files.write(file, unreadable);
        assertThrows(IOException.class, () -> service.save(FIRST_VISITOR, entry("1.00")));
        assertArrayEquals(unreadable, Files.readAllBytes(file));
    }

    @Test
    void comparesConvertedLegacyScoresAndPreservesOriginalRecords() throws IOException {
        JSONObject entries = new JSONObject();
        String daily = "{\"num1\":545.45,\"num2\":9,\"num3\":1,\"num4\":2,\"num10\":1,\"num11\":1,\"result\":\"1.71\"}";
        entries.put("192.0.2.1", daily);
        JSONObject better = JSON.parseObject(daily);
        better.put("num1", "1500");
        better.put("num11", "1.0");
        entries.put(SECOND_VISITOR, better);
        entries.put("onlyOldScore", JSONObject.of("result", "199.99"));
        entries.put("broken", "not json");
        entries.put("badHours", daily.replace("\"num3\":1", "\"num3\":20"));
        entries.put("previousReport", JSONObject.of("reportScore", 22));
        Files.write(file, JSON.toJSONBytes(entries));

        // 旧页面提交只与旧分比较，包含本次在内共五条，三条更低。
        WorkCostRankingVO legacyRank = service.save(FIRST_VISITOR, entry("2.00"));
        assertEquals(5, legacyRank.getTotal());
        assertEquals(2, legacyRank.getRank());
        assertEquals("60.00%", legacyRank.getPercent());

        WorkCostDataDTO report = new WorkCostDataDTO();
        report.setReportScore(new BigDecimal("60.35"));
        WorkCostRankingVO rank = service.save(FIRST_VISITOR, report);
        assertEquals(4, rank.getTotal());
        assertEquals(2, rank.getRank());
        assertEquals("25.00%", rank.getPercent());
        JSONObject stored = JSON.parseObject(Files.readAllBytes(file));
        stored.remove(FIRST_VISITOR);
        assertEquals(entries, stored);

        report.setReportScore(BigDecimal.ZERO);
        WorkCostServiceImpl reopened = new WorkCostServiceImpl(new FileSystemResource(file));
        WorkCostRankingVO updated = reopened.save(SECOND_VISITOR, report);
        assertEquals(4, updated.getTotal());
        assertEquals(4, updated.getRank());
        assertEquals("0.00%", updated.getPercent());
        assertEquals(1, JSON.parseObject(Files.readAllBytes(file)).getJSONObject(SECOND_VISITOR).size());
    }

    private WorkCostDataDTO entry(String result) {
        WorkCostDataDTO entry = new WorkCostDataDTO();
        entry.setResult(result);
        return entry;
    }
}
