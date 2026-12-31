package com.dijia478.visualization.service;

import com.dijia478.visualization.bean.WorkCostDataDTO;
import com.dijia478.visualization.bean.WorkCostRankingVO;

import java.io.IOException;

/**
 * 工作性价比
 *
 * @author dijia478
 * @date 2023/09/26
 */
public interface WorkCostService {

    /**
     * 按浏览器标识替换上一次提交，并返回本次写入后的排名。
     *
     * @param visitorId 浏览器的紧凑 UUID
     * @param data 已校验的测算数据
     * @return 本次成绩的名次、总数及超过比例
     * @throws IOException 榜单读写失败
     */
    WorkCostRankingVO save(String visitorId, WorkCostDataDTO data) throws IOException;
}
